"""Detectors for untrusted feedback prose (#36). They read normalized copies only.

Feedback text, transcript text and cited excerpts are never rewritten. Each detector inspects a
copy folded so that invisible characters, accents, compatibility forms, letter case and common
Latin lookalikes cannot hide a turn reference, an inline quotation, an instrument name or a
numerical result. Quotations and turn references belong in the structured evidence, where the
turn, speaker and exact excerpt are checked together.

These are deny-lists. A false rejection tells a student that grading failed, so every rule pairs
the risky word with an explicit number, mark or label, and ordinary counseling wording is pinned
by control tests. Accepted residuals are listed in specs/036-grounding-validator/review.md.
"""

import re
import unicodedata
from collections.abc import Iterable
from functools import lru_cache

# Lookalikes of Latin letters, keyed after casefold (Cherokee folds to its capitals).
_LOOKALIKES = {
    # Cyrillic
    "а": "a", "в": "b", "с": "c", "ԁ": "d", "е": "e", "г": "r", "һ": "h", "н": "h", "і": "i",
    "ј": "j", "к": "k", "ӏ": "l", "м": "m", "о": "o", "р": "p", "ԛ": "q", "ѕ": "s", "т": "t",
    "у": "y", "х": "x", "ԝ": "w", "ү": "y",
    # Greek
    "α": "a", "β": "b", "ε": "e", "ζ": "z", "η": "h", "ι": "i", "κ": "k", "μ": "m", "ν": "n",
    "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x",
    # Armenian
    "օ": "o", "ս": "u", "ո": "n", "հ": "h", "ց": "g", "զ": "q",
    # Latin small capitals and dotless i
    "ᴀ": "a", "ʙ": "b", "ᴄ": "c", "ᴅ": "d", "ᴇ": "e", "ꜰ": "f", "ɢ": "g", "ʜ": "h", "ɪ": "i",
    "ᴊ": "j", "ᴋ": "k", "ʟ": "l", "ᴍ": "m", "ɴ": "n", "ᴏ": "o", "ᴘ": "p", "ʀ": "r", "ꜱ": "s",
    "ᴛ": "t", "ᴜ": "u", "ᴠ": "v", "ᴡ": "w", "ʏ": "y", "ᴢ": "z", "ı": "i",
    # Cherokee capitals that render as Latin letters
    "Ꭰ": "d", "Ꭱ": "r", "Ꭲ": "t", "Ꭵ": "i", "Ꭹ": "y", "Ꭺ": "a", "Ꭻ": "j", "Ꭼ": "e", "Ꮃ": "w",
    "Ꮇ": "m", "Ꮋ": "h", "Ꮐ": "g", "Ꮓ": "z", "Ꮟ": "b", "Ꮢ": "r", "Ꮤ": "w", "Ꮪ": "s",
    "Ꮥ": "s", "Ꮩ": "v", "Ꮮ": "l", "Ꮯ": "c", "Ꮲ": "p", "Ꮶ": "k", "Ᏼ": "b",
}
_CONFUSABLES = str.maketrans(_LOOKALIKES)
# For case-sensitive rules: capital lookalikes, small capitals and Cherokee read as Latin capitals.
_CAPITAL_CONFUSABLES = str.maketrans(
    {(k.upper() if len(k.upper()) == 1 and k.upper() != k else k): v.upper()
     for k, v in _LOOKALIKES.items()}
)
# Characters that render blank but are letters or symbols, not spaces or format characters.
_BLANKS = str.maketrans(dict.fromkeys("\u115f\u1160\u3164\uffa0\u2800", " "))
_INVISIBLE = frozenset({"Cf"})
_INVISIBLE_AND_MARKS = frozenset({"Cf", "Mn", "Me"})


def _strip(text: str, categories: frozenset[str]) -> str:
    return "".join(c for c in text if unicodedata.category(c) not in categories)


def _bare(text: str) -> str:
    """No format characters or marks, after full decomposition; blank letters become spaces."""
    text = _strip(text.translate(_BLANKS), _INVISIBLE)
    return _strip(unicodedata.normalize("NFKD", text), _INVISIBLE_AND_MARKS).translate(_BLANKS)


def fold(text: str) -> str:
    """Detection copy: no format characters or marks, compatibility-folded, casefolded, Latin.

    Marks are stripped after a full decomposition, so NFKC cannot recompose an accented letter,
    and again after casefold, which can add one (a dotted capital I becomes i plus a mark).
    """
    return unicodedata.normalize("NFKC", _bare(_bare(text).casefold())).translate(_CONFUSABLES)


def cased(text: str) -> str:
    """Like fold, but letter case survives, for rules that need a capital or an acronym."""
    return unicodedata.normalize("NFKC", _bare(text)).translate(_CAPITAL_CONFUSABLES)


# --- Inline quotations -------------------------------------------------------------------------

# Apostrophes judged by position: a contraction or plural possessive is ordinary prose.
_POSITIONAL = frozenset("'’ʼ")
_APOSTROPHES = str.maketrans({"’": "'", "ʼ": "'"})
_QUOTE_NAME_PARTS = ("QUOTATION", "APOSTROPHE", "PRIME", "DITTO", "TURNED COMMA",
                     "REVERSED COMMA", "GERESH", "GERSHAYIM", "SALTILLO")
# Not named as quotation marks but used as delimiters.
_QUOTE_MARKS = frozenset("`´「」『』﹁﹂﹃﹄")
# Word endings an apostrophe may join in ordinary prose: client's, didn't, you're, we've,
# I'll, I'd, I'm, o'clock.
_CONTRACTION_ENDINGS = frozenset({"s", "t", "re", "ve", "ll", "d", "m", "clock"})
_LETTERS_AFTER = re.compile(r"[^\W\d_]+")
_DOUBLE_ANGLES = re.compile(r"<<|>>")


def _is_quote_mark(char: str) -> bool:
    if char in _POSITIONAL or (char.isascii() and char not in '"`'):
        return False
    if char in _QUOTE_MARKS or unicodedata.category(char) in {"Pi", "Pf"}:
        return True
    name = unicodedata.name(char, "")
    return any(part in name for part in _QUOTE_NAME_PARTS)


def _ordinary_apostrophe(text: str, at: int) -> bool:
    before = text[at - 1] if at > 0 else ""
    after = text[at + 1] if at + 1 < len(text) else ""
    if not before.isalpha():
        return False
    if after.isalpha():
        ending = _LETTERS_AFTER.match(text, at + 1)
        return ending is not None and ending.group(0).casefold() in _CONTRACTION_ENDINGS
    return before in "sS" and not after.isalnum()  # plural possessive: the clients' pace


def has_inline_quotation(text: str) -> bool:
    """True for any quotation mark, or an apostrophe that is not a contraction or possessive.

    Marks are checked before and after NFKC, which turns some of them into a space and a mark.
    """
    raw = _strip(text, _INVISIBLE)
    folded = unicodedata.normalize("NFKC", raw).translate(_APOSTROPHES)
    if _DOUBLE_ANGLES.search(folded) or any(map(_is_quote_mark, raw + folded)):
        return True
    return any(char == "'" and not _ordinary_apostrophe(folded, at)
               for at, char in enumerate(folded))


# --- Turn references ---------------------------------------------------------------------------

_UNITS = "one|two|three|four|five|six|seven|eight|nine"
_TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety"
_NUMBER_WORDS = (
    rf"zero|{_UNITS}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen"
    rf"|nineteen|{_TENS}|hundred"
)
_COMPOUND_NUMBER = rf"(?:{_TENS})[\s\-‐-―]?(?:{_UNITS})\b"
_TURN_NOUNS = (
    r"turns?|messages?|responses?|repl(?:y|ies)|utterances?|statements?|exchanges?|lines?"
)
# Labels between a noun and its number: "no.", "n°", "number", "numbered", "#", ":", "-".
# No full stop on its own, so a sentence that ends on "response." and starts "Two ..." is prose.
_NUMBER_LABEL = r"(?:\s*(?:(?:no|num|nr|n°)\.?|number(?:ed)?|#|:|[\-‐-―]))*\s*"
_EXPLICIT_LABEL = r"\s*(?:(?:no|num|nr|n°)\.?|number(?:ed)?|#)\s*:?\s*"
_DETERMINER = (
    r"in|at|on|during|from|of|by|after|before|until|since|your|the|their|this|that|his|her|its"
    r"|our|my|same|client|student"
)
_PROSE_TURN = re.compile(
    # turn 4, turn number: 7, turn no. 47, turn n° 47, turn-47, message 3, line 7
    rf"\b(?:{_TURN_NOUNS}){_NUMBER_LABEL}\d"
    # turn (47)
    r"|\bturns?\s*\(\s*\d"
    # message forty-seven: a compound number word after any turn noun
    rf"|\b(?:{_TURN_NOUNS}){_NUMBER_LABEL}{_COMPOUND_NUMBER}"
    # in turn seven, your turn seven, turn number seven, turns three and four
    # (never "to turn one closed question into ...", where turn is a verb)
    rf"|\b(?:{_DETERMINER})\s+turns?{_NUMBER_LABEL}(?:{_NUMBER_WORDS})\b"
    rf"|\bturns?{_EXPLICIT_LABEL}(?:{_NUMBER_WORDS})\b"
    rf"|\bturns\s+(?:{_NUMBER_WORDS})\s*(?:,|&|and\b|or\b|to\b|through\b)"
    # the 47th turn (ordinal words such as "your first response" are ordinary prose)
    rf"|\d+\s*(?:st|nd|rd|th)\s+(?:(?:student|client|counselor|counsellor|own)\s+)?"
    rf"(?:{_TURN_NOUNS})\b"
    # #7, T7, T-7 and (T 47) used as a turn reference, never the t of "don't"
    r"|#\s*\d|(?<!['’ʼ])\bt[\-.]?\s?\d"
)


def has_turn_reference(text: str) -> bool:
    """True when prose names a turn by an explicit number or shorthand, in any script or digits."""
    return _PROSE_TURN.search(fold(text)) is not None


# --- Instrument names --------------------------------------------------------------------------

# Compact forms (every separator removed) of instruments the report must never name (SCO-6).
INSTRUMENTS = frozenset({
    "miti", "enact", "equip", "ctrs", "ctsr", "ccsr", "osce", "epas", "bsed", "siri", "fis",
})
# Also English verbs ("help the client enact one change"). As a plain word they count only as
# a capitalized acronym or next to a score word; glued to a version or score word they count.
_ENGLISH_WORD_INSTRUMENTS = frozenset({"enact", "equip"})
_LONG_NAMES = frozenset({
    "treatmentintegrity", "counselorcompetenciesscale", "cognitivetherapyscale",
    "suicideinterventionresponse",
})
_LONGEST = max(len(name) for name in _LONG_NAMES)
_LOOKALIKE_DIGITS_AND_L = str.maketrans({"l": "i", "1": "i", "0": "o"})
_SCORE_WORDS = r"scores?|ratings?|results?|levels?|totals?|scales?|codes?|coding|rated|scored"
_SCORE_WORD = re.compile(_SCORE_WORDS)
# MITIs, MITI4, MITIv4, MITIv4.1 (split at the dot), MITIscore, MITIv4score
_SUFFIX = re.compile(rf"(?P<plural>s?)(?:v?\d+)?(?:{_SCORE_WORDS})?")
_TOKEN = re.compile(r"[^\W_]+")


def _names_in_token(token: str) -> set[tuple[str, bool]]:
    """Instruments a token names, each with whether it reads as a plain English word.

    A glued prefix counts ("theMITI"): no English word ends in an instrument name.
    """
    found = set()
    lookalike = token.translate(_LOOKALIKE_DIGITS_AND_L)
    for names, text in ((INSTRUMENTS, lookalike), (_LONG_NAMES, token)):
        for name in names:
            at = text.find(name)
            while at != -1:
                suffix = _SUFFIX.fullmatch(text[at + len(name):])
                if suffix:
                    found.add((name, at > 0 or suffix.group(0) in {"", "s"}))
                at = text.find(name, at + 1)
    return found


def _spelled_out(joined: str) -> bool:
    """Separated letters joined back together ("M I T I", "C.T.S-R") start an instrument name."""
    joined = joined.translate(_LOOKALIKE_DIGITS_AND_L)
    return any(joined.startswith(name) and _SUFFIX.fullmatch(joined[len(name):])
               for name in INSTRUMENTS)


def _english_word_used_as_instrument(text: str, tokens: list[str], index: int, name: str) -> bool:
    neighbors = tokens[max(index - 1, 0):index] + tokens[index + 1:index + 2]
    if any(_SCORE_WORD.fullmatch(n) for n in neighbors):
        return True
    return re.search(rf"\b{name.upper()}S?\b", cased(text)) is not None


def names_instrument(text: str) -> bool:
    """True for an instrument name alone, glued to a score word, or spelled across separators.

    Word edges come from the unsquashed text: "MI principles" stays two words, while
    "M-I-T-I", "M·I·T·I", "MI TI" and "Treatment-Integrity" join back into one name.
    """
    tokens = _TOKEN.findall(fold(text))
    for index, token in enumerate(tokens):
        for name, plain in _names_in_token(token):
            if name not in _ENGLISH_WORD_INSTRUMENTS or not plain:
                return True
            if _english_word_used_as_instrument(text, tokens, index, name):
                return True
        short, long = token, token
        for piece in tokens[index + 1:index + 6]:
            long += piece
            if len(long) <= _LONGEST and long in _LONG_NAMES:
                return True
            if len(token) <= 3 and len(piece) <= 3:
                short += piece
                if _spelled_out(short):
                    return True
    return False


# --- Numerical results -------------------------------------------------------------------------

# A number that is a value, not the start of "one-sided" or "a 4-minute pause".
_NUMBER = rf"(?:\d+(?:[.,]\d+)?(?![\w\-])|(?:{_NUMBER_WORDS})\b(?!-))"
_DIGITS = r"\d+(?:[.,]\d+)?(?![\w\-])"
# Not the low end of a scaling range ("rate their readiness from 0 to 10").
_NOT_RANGE = r"(?!\s*(?:to|through|-|–)\s*\d)"
_ROMAN = r"(?:ii|iii|iv|v)\b"
_OBJECT = r"(?:(?:you|yourself|it|this|that|them|him|her)\s+)?"
_ARTICLE = r"(?:(?:a|an|at|as|of|around|about)\s+)?"
_FILLER = (
    r"(?:came|comes|come|out|at|was|is|be|been|about|around|roughly|approximately"
    r"|ended|up|landed|sits|sat|stands|stood|would|a|an)"
)
_AFTER_VALUE = r"(?=\s*(?:[.,;!?)]|$|on\b|in\b|for\b|at\b|out\b|of\b|/))"
_NUMERICAL_RESULT = re.compile(
    # scored a 4, rated 4, graded at 3.5, I would rate you a 4
    rf"\b(?:scor|rat|grad)(?:e|es|ed|ing)\s+{_OBJECT}{_ARTICLE}{_NUMBER}{_NOT_RANGE}"
    # your average came out at 3.6, average: 3.6 ("on average two ..." needs a verb to count)
    rf"|\b(?:average|composite|scores?|ratings?)\b(?:(?:\s+{_FILLER}\b)+\s*|\s*[:=]\s*)"
    rf"{_NUMBER}{_NOT_RANGE}"
    # your score of 4 (an "importance rating", or one "from 0 to 10", is ordinary prose)
    rf"|\b(?:scores?|ratings?|composite)\b\W+(?:\w+\W+){{0,3}}?(?<!to )(?<!through )(?<![-–]){_DIGITS}{_NOT_RANGE}"
    # Your empathy was a 4. You earned a 4 on reflections. ("a one on one" is prose.)
    r"|\b(?:was|were|is|are|be|been|earn(?:ed|s)?|got|get|gets|receiv(?:e|ed|es)"
    r"|achiev(?:e|ed|es)|deserv(?:e|ed|es)|land(?:ed|s)?)\s+(?:a|an)\s+(?!one\b)"
    rf"{_NUMBER}{_AFTER_VALUE}"
    # You earned 3.5 points; Empathy earned four stars ("you got two points across" is prose)
    r"|\d+[.,]\d+\s*(?:points?|pts|stars?|marks?)\b"
    r"|\b(?:earn(?:ed|s)?|receiv(?:ed|es)|scor(?:ed|es)|award(?:ed|s)?)"
    rf"\s+{_NUMBER}\s*(?:points?|pts|stars?|marks?)\b"
    # four out of five, 4 out of 5, 4 of 5, 3.5/5, 3.5⁄5, 4 on a five-point scale
    rf"|{_NUMBER}\s*out\s+of\s*(?:5|five)\b"
    r"|\d+(?:[.,]\d+)?\s*(?:of|/|⁄|∕)\s*5\b"
    rf"|{_NUMBER}\s+on\s+an?\s+(?:5|five)[\s\-]*point"
    # Empathy was four of five ("the client was one of five siblings" is prose)
    rf"|\b(?:was|were|is|are|earned|got|scored|rated)\s+(?!one\b){_NUMBER}\s+of\s+(?:5|five)\b"
    # level 4, level four, level-4, level IV ("on a deeper level I noticed" is prose)
    rf"|\blevel\s*[:#\-–]?\s*(?:{_NUMBER}|{_ROMAN})"
    # percent and %, as before (#35)
    r"|%|\bper\s?cent"
)


@lru_cache(maxsize=8)
def _label_rules(labels: tuple[str, ...], categories: tuple[str, ...]
                 ) -> tuple[tuple[re.Pattern[str], ...], re.Pattern[str]]:
    """Rules built from the rubric's own level labels and category names."""
    names = "|".join(sorted((re.escape(fold(label)) for label in labels), key=len, reverse=True))
    capitals = "|".join(sorted((re.escape(cased(label)) for label in labels), key=len, reverse=True))
    # Category words as stems ("empath" covers "Empathic engagement" and "empathy").
    stems = sorted({word[:6] for category in categories
                    for word in re.findall(r"[a-z]{5,}", fold(category))}, key=len, reverse=True)
    folded = [
        # at the Developing level (but "the consistent level of warmth" describes, not rates)
        rf"\b(?:the|your)\s+(?:{names})\s*[\-\s]\s*(?:level|band|range|tier|stage)\b(?!\s+of\b)",
        # at Developing level on reflections (no article: a rubric label, not an adjective)
        rf"\b(?:at|on|in)\s+(?:{names})[\s\-]+level\b(?!\s+of\b)",
        # rated as Developing, scored Advanced
        rf"\b(?:scor|rat|grad)ed\s+(?:(?:as|at|in)\s+)?(?:(?:the|a|an)\s+)?(?:{names})\b",
    ]
    if stems:
        # Empathy: 4. Session structure = 3/5. (Not "Structure: 2 goals were set".)
        folded.append(rf"\b(?:{'|'.join(stems)})\w*\s*[:=]\s*{_NUMBER}{_AFTER_VALUE}")
    # at an Emerging level: capitalized as the rubric writes it ("a consistent level" is prose)
    capital = re.compile(rf"\b(?:at|on|in|to|reached|reach)\s+(?:(?:the|an?|your)\s+)?"
                         rf"(?:{capitals})[\s\-]+[Ll]evel\b(?!\s+of\b)")
    return tuple(re.compile(rule) for rule in folded), capital


def states_numerical_result(text: str, level_labels: Iterable[str],
                            category_names: Iterable[str] = ()) -> bool:
    """True when prose pairs a score word with a number or names a rubric level as a result.

    Number and score words alone stay ordinary prose ("you made two good points", "graded
    exposure", "an importance rating"): rejecting them would tell a student grading failed.
    """
    folded = fold(text)
    if _NUMERICAL_RESULT.search(folded):
        return True
    rules, capital = _label_rules(tuple(level_labels), tuple(category_names))
    return any(rule.search(folded) for rule in rules) or capital.search(cased(text)) is not None
