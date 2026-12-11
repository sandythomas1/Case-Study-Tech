"""The fixed bench script: what the counselor says, one line per clip (T3, T13).

The single source of the reference text. ``scripts/make_bench_clips.py`` voices
line N into ``clips/NN.pcm``, and the clips route returns line N with clip N,
so the harness scores each transcript against it (WER). Every line is something
a counselor might say in a routine intake or to a resistant client, and none
touches crisis content. Numbers are written as words. The text is synthetic
and public, but it stays out of logs like any text (DAT-7).
"""

from typing import Final

LINES: Final[tuple[str, ...]] = (
    "Hi, thanks for coming in today. What brings you here?",
    "Can you tell me a little more about what a typical week looks like for you?",
    "It sounds like work has been taking up most of your energy lately.",
    "How have you been sleeping over the past couple of weeks?",
    "What would you like to be different by the end of our time together?",
    "I hear that you were not sure about coming here today.",
    "That makes sense. Coming to counseling was not your idea.",
    "Who in your life do you feel you can talk to when things get busy?",
    "What has helped you get through stressful times before?",
    "It sounds like you feel frustrated when people tell you what to do.",
    "You get to decide what we talk about here.",
    "Can you walk me through what happened the last time you felt that way?",
    "On a usual day, how much time do you get for yourself?",
    "What do you enjoy doing when you have a free afternoon?",
    "I noticed you paused there. What was going through your mind?",
    "It seems like part of you wants things to change and part of you does not.",
    "How would your friends describe you?",
    "What did you hope I would understand about you today?",
    "Let me check that I have this right. You moved here last spring for a new job.",
    "How has the move affected your routines and your relationships?",
    "What feels most important for us to focus on first?",
    "You mentioned your sister earlier. Tell me more about her.",
    "It sounds like you have been carrying a lot on your own.",
    "When you say things are fine, what does fine look like for you?",
    "What would a good week look like if things were going well?",
    "I appreciate you being honest with me about that.",
    "How do you usually handle disagreements at home?",
    "What is one small step you might take before we meet again?",
    "It sounds like you are tired of explaining yourself to others.",
    "What do you think your teacher hoped would happen when she suggested this?",
    "We have a few minutes left. How has this conversation felt for you?",
    "Thank you for sharing that with me. We can pick this up next time.",
)
