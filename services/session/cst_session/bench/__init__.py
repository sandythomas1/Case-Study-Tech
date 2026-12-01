"""Speech provider bench (#20). Development only, removed before production.

Two guarded routes time a full voice turn against each listed provider, using
committed synthetic clips only. ``main.py`` adds them only when
``CST_SPEECH_BENCH=enabled`` in the development project (T2).
"""

from typing import Final

# The only project the bench may run in, and the only quota project for its clips
# (#20, T2, T9).
BENCH_PROJECT: Final = "casestudy-tech-dev-2e03d0"
