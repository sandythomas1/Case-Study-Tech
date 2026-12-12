"""Detectors for untrusted feedback prose (#36). They read normalized copies only.

Feedback text, transcript text and cited excerpts are never rewritten. Each detector inspects a
copy folded so that invisible characters, accents, compatibility forms, letter case and
Cyrillic/Greek lookalikes cannot hide a turn reference, an inline quotation, an instrument name
or a numerical result. Quotations and turn references belong in the structured evidence, where
the turn, speaker and exact excerpt are checked together.
"""

import re
import unicodedata
from collections.abc import Iterable

# Cyrillic and Greek letters that render like Latin ones, after casefold.
_CONFUSABLES = str.maketrans({
    "а": "a", "в": "b", "с": "c", "ԁ": "d", "е": "e", "һ": "h", "н": "h", "і": "i", "ј": "j",
    "к": "k", "ӏ": "l", "м": "m", "о": "o", "р": "p", "ԛ": "q", "ѕ": "s", "т": "t", "у": "y",
    "х": "x", "ԝ": "w", "ү": "y",
    "α": "a", "β": "b", "ε": "e", "ζ": "z", "η": "h", "ι": "i", "κ": "k", "μ": "m", "ν": "n",
    "ο": "o", "ρ": "p", "τ": "t", "υ": "y", "χ": "x",
})


def _strip(text: str, categories: frozenset[str]) -> str:
    return "".join(c for c in text if unicodedata.category(c) not in categories)


_INVISIBLE = frozenset({"Cf"})
_INVISIBLE_AND_MARKS = frozenset({"Cf", "Mn", "Me"})


def fold(text: str) -> str:
    """Detection copy: no format characters or marks, compatibility-folded, casefolded, Latin.

    Marks are stripped after a full decomposition, so NFKC cannot recompose an accented letter,
    and again after casefold, which can add one (a dotted capital I becomes i plus a mark).
    """
    text = _strip(unicodedata.normalize("NFKD", _strip(text, _INVISIBLE)), _INVISIBLE_AND_MARKS)
    text = _strip(unicodedata.normalize("NFKD", text.casefold()), _INVISIBLE_AND_MARKS)
    return unicodedata.normalize("NFKC", text).translate(_CONFUSABLES)


def light(text: str) -> str:
    """Quotation copy: no format characters, compatibility-folded (a fullwidth quote is a quote)."""
    return unicodedata.normalize("NFKC", _strip(text, _INVISIBLE))


# --- Inline quotations -------------------------------------------------------------------------

_APOSTROPHES = str.maketrans({"’": "'", "ʼ": "'"})
# Pi/Pf cover the curly, angle and low-9 marks; these are the remaining quotation lookalikes.
_QUOTE_MARKS = frozenset(
    '"`´‚‛„‟′″‴‵‶‷׳״'
    "❛❜❝❞❠「」『』〝〞〟＂＇"
)
# Word endings an apostrophe may join in ordinary prose: client's, didn't, you're, we've,
# I'll, I'd, I'm, o'clock.
_CONTRACTION_ENDINGS = frozenset({"s", "t", "re", "ve", "ll", "d", "m", "clock"})
_LETTERS_AFTER = re.compile(r"[^\W\d_]+")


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
    """True for any quotation mark, or an apostrophe that is not a contraction or possessive."""
    text = light(text).translate(_APOSTROPHES)
    for at, char in enumerate(text):
        if char in _QUOTE_MARKS or unicodedata.category(char) in {"Pi", "Pf"}:
            return True
        if char == "'" and not _ordinary_apostrophe(text, at):
            return True
    return False


# --- Turn references ---------------------------------------------------------------------------

_NUMBER_WORDS = (
    "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen"
    "|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy"
    "|eighty|ninety|hundred"
)
_ORDINAL_WORDS = (
    "first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth"
    "|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth"
    "|thirtieth|fortieth|fiftieth"
)
_TURN_NOUNS = (
    r"turns?|messages?|responses?|repl(?:y|ies)|utterances?|statements?|exchanges?"
)
# One optional label between the noun and its number. No full stop on its own, so a sentence
# that ends on "response." and starts "Two ..." stays ordinary prose.
_NUMBER_LABEL = r"\s*(?:(?:no|num|nr)\.?|number|#|:|[\-‐-―])?\s*"
_PROSE_TURN = re.compile(
    # turn 4, turn #4, turn number 47, turn no. 47, turn-47, turns 4 and 5, message 3
    rf"\b(?:{_TURN_NOUNS}){_NUMBER_LABEL}\d"
    # turn seven, turn number seven (only "turn": "a response two minutes later" is prose)
    rf"|\bturns?{_NUMBER_LABEL}(?:{_NUMBER_WORDS})\b"
    # the 47th turn, your seventh turn, the third client response
    rf"|(?:\d+\s*(?:st|nd|rd|th)|\b(?:{_ORDINAL_WORDS}))"
    rf"\s+(?:(?:student|client|counselor|counsellor|own)\s+)?(?:{_TURN_NOUNS})\b"
    # #7 and T7 used as a turn reference
    r"|#\s*\d|\bt[\-.]?\d"
)


def has_turn_reference(text: str) -> bool:
    """True when prose names a turn by number, ordinal or shorthand, in any script or digits."""
    return _PROSE_TURN.search(fold(text)) is not None


# --- Instrument names --------------------------------------------------------------------------

# Compact forms (every separator removed) of instruments the report must never name (SCO-6).
INSTRUMENTS = frozenset({
    "miti", "enact", "equip", "ctrs", "ctsr", "ccsr", "osce", "epas", "bsed", "siri", "fis",
})
_LOOKALIKE_DIGITS_AND_L = str.maketrans({"l": "i", "1": "i", "0": "o"})
_SCORE_SUFFIX = re.compile(
    r"(?:\d+|scores?|ratings?|results?|levels?|totals?|scales?|codes?|coding|rated|scored)?"
)
_TOKEN = re.compile(r"[^\W_]+")


def _is_instrument(compact: str) -> bool:
    compact = compact.translate(_LOOKALIKE_DIGITS_AND_L)
    return any(compact.startswith(name) and _SCORE_SUFFIX.fullmatch(compact[len(name):])
               for name in INSTRUMENTS)


def names_instrument(text: str) -> bool:
    """True for an instrument name alone, glued to a score word, or spelled across separators.

    Word edges come from the unsquashed text: "MI principles" stays two words, while
    "M-I-T-I", "M·I·T·I" and "MI TI" join short pieces back into one name.
    """
    tokens = _TOKEN.findall(fold(text))
    for start, token in enumerate(tokens):
        if _is_instrument(token):
            return True
        joined = token
        for piece in tokens[start + 1:start + 6]:
            if len(token) > 3 or len(piece) > 3:
                break
            joined += piece
            if _is_instrument(joined):
                return True
    return False


# --- Numerical results -------------------------------------------------------------------------

_NUMBER = rf"(?:\d+(?:[.,]\d+)?|(?:{_NUMBER_WORDS})\b)"
# No "of": "an average of two open questions" describes the conversation, not a result.
_FILLER = (
    r"(?:came|comes|come|out|at|was|is|be|been|about|around|roughly|approximately"
    r"|ended|up|landed|sits|sat|stands|stood|would|a|an)"
)
_NUMERICAL_RESULT = re.compile(
    # scored a 4, rated 4, graded at 3.5
    rf"\b(?:scor|rat|grad)(?:e|es|ed|ing)\s+(?:(?:a|an|at|as|of|around|about)\s+)?{_NUMBER}"
    # your average came out at 3.6, average: 3.6 ("on average two ..." needs a verb to count)
    rf"|\b(?:average|composite|scores?|ratings?)\b(?:(?:\s+{_FILLER}\b)+\s*|\s*[:=]\s*){_NUMBER}"
    # four out of five, 4 out of 5, 4 of 5, 3.5/5, 3.5⁄5
    rf"|{_NUMBER}\s*out\s+of\s*(?:5|five)\b"
    r"|\d+(?:[.,]\d+)?\s*(?:of|/|⁄|∕)\s*5\b"
    # level 4, level four
    rf"|\blevel\s*[:#]?\s*{_NUMBER}"
)


def _level_label_pattern(labels: Iterable[str]) -> re.Pattern[str]:
    names = "|".join(sorted((re.escape(fold(label)) for label in labels), key=len, reverse=True))
    return re.compile(
        # at the Developing level (but "the consistent level of warmth" describes, not rates)
        rf"\b(?:the|your)\s+(?:{names})\s*[\-\s]\s*(?:level|band|range|tier|stage)\b(?!\s+of\b)"
        # rated as Developing, scored Advanced
        rf"|\b(?:scor|rat|grad)ed\s+(?:(?:as|at|in)\s+)?(?:(?:the|a|an)\s+)?(?:{names})\b"
    )


def states_numerical_result(text: str, level_labels: Iterable[str]) -> bool:
    """True when prose pairs a score word with a number or names a rubric level as a result.

    Number and score words alone stay ordinary prose ("you made two good points", "graded
    exposure"): rejecting them would tell a student grading failed for no reason.
    """
    folded = fold(text)
    return (_NUMERICAL_RESULT.search(folded) is not None
            or _level_label_pattern(level_labels).search(folded) is not None)
