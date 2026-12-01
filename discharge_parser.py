"""Discharge summary parser for GharWapas.

Extracts structured medications, follow-up appointments, dietary instructions,
and recovery precautions from hospital discharge text, while explicitly
flagging missing, ambiguous, or conflicting medical details for human verification.
"""

from __future__ import annotations

import re
import uuid
from typing import Any


TIMING_KEYWORDS = {
    "morning": ["morning", "breakfast", "am", "od-m", "before breakfast", "after breakfast", "1-0-0", "1-0-1", "1-1-1"],
    "afternoon": ["afternoon", "lunch", "noon", "pm", "0-1-0", "1-1-1"],
    "evening": ["evening", "tea", "0-0-1", "1-0-1", "1-1-1"],
    "night": ["night", "bedtime", "dinner", "hs", "at night", "before sleep", "0-0-1", "1-0-1", "1-1-1"],
}

TIME_DEFAULTS = {
    "morning": "08:00 AM",
    "afternoon": "01:30 PM",
    "evening": "06:30 PM",
    "night": "09:00 PM",
}


def _extract_schedule_pattern(line: str) -> list[str]:
    """Parse classic Indian prescription patterns like 1-0-1 or 1-0-0."""
    match = re.search(r"\b([01])\s*-\s*([01])\s*-\s*([01])\b", line)
    if not match:
        return []
    m, a, n = match.groups()
    slots: list[str] = []
    if m == "1":
        slots.append("morning")
    if a == "1":
        slots.append("afternoon")
    if n == "1":
        slots.append("night")
    return slots


def _detect_food_relation(line_lower: str) -> str:
    has_before = any(k in line_lower for k in ["before breakfast", "empty stomach", "before food", "before meal", "ac "])
    has_after = any(k in line_lower for k in ["after breakfast", "after lunch", "after dinner", "after food", "after meal", "pc "])
    if has_before and has_after:
        return "Conflicting (before & after)"
    if "before breakfast" in line_lower:
        return "Before breakfast"
    if has_before:
        return "Before food"
    if "after breakfast" in line_lower:
        return "After breakfast"
    if "after dinner" in line_lower:
        return "After dinner"
    if has_after:
        return "After food"
    if "with food" in line_lower or "with meal" in line_lower:
        return "With food"
    return ""


def _detect_slots(line_lower: str) -> list[str]:
    slots = _extract_schedule_pattern(line_lower)
    if slots:
        return slots
    found: list[str] = []
    for slot in ("morning", "afternoon", "evening", "night"):
        if any(kw in line_lower for kw in TIMING_KEYWORDS[slot]):
            found.append(slot)
    if "twice daily" in line_lower or "bd" in line_lower:
        return ["morning", "night"]
    if "thrice daily" in line_lower or "tds" in line_lower:
        return ["morning", "afternoon", "night"]
    return found


def parse_medication_line(raw_line: str) -> dict[str, Any] | None:
    """Parse a single medication line and flag missing or conflicting fields."""
    line = raw_line.strip(" -•*\t")
    if not line:
        return None

    med_prefix = re.match(
        r"^(?:tab\.?|tablet|cap\.?|capsule|syp\.?|syrup|inj\.?|drop|drops)?\s*([A-Za-z][A-Za-z0-9\-\s]{1,36}?)(?:\s+(\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|iu)))?(?:\s*[-:,–]\s*(.*))?$",
        line,
        re.IGNORECASE,
    )
    if not med_prefix:
        return None

    name_part = (med_prefix.group(1) or "").strip()
    dosage = (med_prefix.group(2) or "").strip()
    rest = (med_prefix.group(3) or "").strip()

    # Fallback dosage scan anywhere in line
    if not dosage:
        dosage_match = re.search(r"\b(\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|iu))\b", line, re.IGNORECASE)
        if dosage_match:
            dosage = dosage_match.group(1)
            name_part = re.sub(re.escape(dosage), "", name_part, flags=re.IGNORECASE).strip(" -,:")

    # Clean trailing words from name if there was no separator
    if not rest and " " in name_part:
        tokens = name_part.split()
        # Keep up to 2 tokens for medicine name unless second token is timing word
        timing_words = {"once", "twice", "daily", "morning", "afternoon", "evening", "night", "before", "after", "take", "1", "2"}
        clean_tokens: list[str] = []
        remainder_tokens: list[str] = []
        hit_remainder = False
        for tok in tokens:
            if not hit_remainder and tok.lower() not in timing_words and not re.match(r"^[01]-[01]-[01]$", tok):
                clean_tokens.append(tok)
            else:
                hit_remainder = True
                remainder_tokens.append(tok)
        name_part = " ".join(clean_tokens[:2]).strip()
        rest = " ".join(remainder_tokens).strip()

    if not name_part or len(name_part) < 2:
        return None

    line_lower = line.lower()
    slots = _detect_slots(line_lower)
    food_relation = _detect_food_relation(line_lower)

    qty_match = re.search(r"\b(\d+(?:/\d+)?)\s*(?:tablet|tab|capsule|cap|spoon|ml|drop)s?\b", line_lower)
    quantity = qty_match.group(0) if qty_match else "1 tablet"

    issues: list[str] = []
    if not dosage:
        issues.append("Missing dosage (mg/ml) — confirm from prescription")
    if not slots:
        issues.append("Missing or unclear time of day — please select schedule")
    if not food_relation and "syp" not in line_lower:
        issues.append("Food timing unclear (before or after meals?)")
    if ("before" in line_lower and "after" in line_lower) or ("sos" in line_lower and slots):
        issues.append("Conflicting instructions detected — verify with discharge sheet")

    time_labels = [TIME_DEFAULTS[s] for s in slots] if slots else []
    instructions_parts = [quantity]
    if food_relation:
        instructions_parts.append(food_relation.lower())
    if rest and rest.lower() not in food_relation.lower():
        clean_rest = re.sub(r"\b[01]-[01]-[01]\b", "", rest).strip(" ,;-")
        if clean_rest and len(clean_rest) <= 80:
            instructions_parts.append(clean_rest)

    return {
        "id": f"med-{uuid.uuid4().hex[:8]}",
        "name": name_part.title(),
        "dosage": dosage or "Needs verification",
        "quantity": quantity,
        "slots": slots or ["morning"],
        "times": time_labels or ["Needs verification"],
        "foodRelation": food_relation or "Needs verification",
        "instructions": ", ".join(dict.fromkeys(instructions_parts)),
        "simpleExplanation": f"Take {quantity} of {name_part.title()} ({dosage or 'check dose'}) {food_relation.lower() if food_relation else 'as confirmed'} in the {', '.join(slots) if slots else 'scheduled time'}.",
        "needsVerification": len(issues) > 0,
        "verificationIssues": issues,
        "verified": len(issues) == 0,
        "teachBackStatus": "pending",
        "statusBySlot": {s: "upcoming" for s in (slots or ["morning"])},
    }


def parse_discharge_summary(text: str) -> dict[str, Any]:
    """Extract medications, appointments, diet, and precautions from discharge summary text."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    medications: list[dict[str, Any]] = []
    appointments: list[dict[str, Any]] = []
    diet_avoid: list[str] = []
    diet_eat: list[str] = []
    precautions: list[str] = []
    flags: list[str] = []

    section = "general"
    for line in lines:
        low = line.lower()
        is_med_line = bool(re.match(r"^(?:tab\.?|tablet|cap\.?|capsule|syp\.?|syrup|inj\.?|drop|drops)\b", low))
        is_header_candidate = (not is_med_line) and (line.endswith(":") or len(line.split()) <= 5)

        if is_header_candidate and any(h in low for h in ["medication", "medicines", "rx", "prescription", "drugs to take"]):
            section = "meds"
            continue
        if is_header_candidate and any(h in low for h in ["follow-up", "follow up", "appointment", "review date", "next visit"]):
            section = "appointments"
            if ":" in line and len(line.split(":", 1)[1].strip()) > 3:
                line = line.split(":", 1)[1].strip()
            else:
                continue
        if is_header_candidate and any(h in low for h in ["diet", "food", "nutrition"]):
            section = "diet"
            if ":" in line and len(line.split(":", 1)[1].strip()) > 3:
                line = line.split(":", 1)[1].strip()
            else:
                continue
        if is_header_candidate and any(h in low for h in ["precaution", "warning", "activity", "wound care", "instructions"]):
            section = "precautions"
            if ":" in line and len(line.split(":", 1)[1].strip()) > 3:
                line = line.split(":", 1)[1].strip()
            else:
                continue

        if section == "meds" or is_med_line:
            parsed = parse_medication_line(line)
            if parsed:
                medications.append(parsed)
                if parsed["needsVerification"]:
                    flags.append(f"{parsed['name']}: {'; '.join(parsed['verificationIssues'])}")
            continue

        if section == "appointments" or any(k in low for k in ["follow up", "follow-up", "dr.", "cardiology", "orthopedic", "opd", "review on"]):
            date_match = re.search(
                r"(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{2,4})?|\d{4}-\d{2}-\d{2})",
                line,
                re.IGNORECASE,
            )
            time_match = re.search(r"\b(\d{1,2}:\d{2}\s*(?:am|pm)?)\b", line, re.IGNORECASE)
            appointments.append({
                "id": f"appt-{uuid.uuid4().hex[:8]}",
                "title": re.sub(r"^[-•*\s]+", "", line)[:80],
                "date": date_match.group(1) if date_match else "Date needs confirmation",
                "time": time_match.group(1).upper() if time_match else "10:00 AM",
                "doctor": "Hospital OPD / Treating Doctor",
                "location": "Hospital Follow-up Clinic",
                "notes": line.strip(" -•*"),
                "needsVerification": date_match is None,
            })
            if date_match is None:
                flags.append(f"Appointment date missing in: '{line[:50]}'")
            continue

        if section == "diet" or any(k in low for k in ["avoid", "do not eat", "no salt", "no sugar", "low oil", "drink water", "soft food"]):
            clean = line.strip(" -•*")
            if any(k in low for k in ["avoid", "no ", "don't", "do not", "limit", "restrict", "spicy", "fried", "oily", "salty"]):
                diet_avoid.append(clean)
            else:
                diet_eat.append(clean)
            continue

        if section == "precautions" or any(k in low for k in ["lift", "walk", "wound", "dressing", "bath", "stairs", "emergency", "fever", "chest pain"]):
            precautions.append(line.strip(" -•*"))

    # Check duplicate medicine conflicts
    seen_names: dict[str, int] = {}
    for med in medications:
        key = med["name"].lower()
        seen_names[key] = seen_names.get(key, 0) + 1
    for key, count in seen_names.items():
        if count > 1:
            flags.append(f"Duplicate medicine entry detected for '{key.title()}' — confirm whether doses should be merged.")
            for med in medications:
                if med["name"].lower() == key:
                    med["needsVerification"] = True
                    med["verified"] = False
                    med["verificationIssues"].append("Duplicate entry in discharge summary")

    if not medications:
        flags.append("No medications could be extracted automatically. Please enter them manually or check the text format.")

    return {
        "medications": medications,
        "appointments": appointments,
        "diet": {
            "eat": diet_eat or ["Light home-cooked food and plenty of clean drinking water"],
            "avoid": diet_avoid or ["Excess salt, oily/fried food, and sugary snacks"],
        },
        "precautions": precautions or ["Keep surgical/recovery area clean and dry; do not lift heavy weights."],
        "flags": flags,
        "hasUnverifiedItems": len(flags) > 0 or any(m["needsVerification"] for m in medications),
    }
