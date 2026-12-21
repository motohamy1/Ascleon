# Ascleon AI Lecturer

The interactive teaching experience in which Dr. Ascleon guides a student from complex source pages to genuine clinical understanding through voice, dynamic staging, and live dialogue.

## Language

**Lecture Scope**:
The hard-locked, 1-indexed PDF page range (`[startPage, endPage]`) that bounds what Dr. Ascleon teaches and which Source Study pages may sync.
_Avoid_: chapter guess, auto-scope

**Teaching Beat**:
A complete conceptual teaching unit within a lecture—such as a clinical hook, causal mechanism, clinical pearl, management step, or recall check—whose length is governed by what the concept needs rather than a fixed word cap.
_Avoid_: slide, summary card, section

**Teaching Cue**:
An atomic spoken-and-visual moment inside a Teaching Beat that pairs one spoken thought with its exact stage mode, optional Thought Bubble, board or exhibit reveal, and professor gesture.
_Avoid_: keyframe fraction, timed caption

**Direct Talk Mode**:
The stage state where the whiteboard recedes into a clean studio backdrop and Dr. Ascleon speaks directly to the student, optionally displaying a Thought Bubble on the right panel.
_Avoid_: doctor closeup, overlay mode

**Board Mode**:
The stage state where the spatial canvas is in full focus and Dr. Ascleon hops and rolls across active elements while using a professor's pointer stick to guide attention.
_Avoid_: canvas focus, roamer mode

**Thought Bubble**:
A concise mental model, clinical intuition, analogy, or exam trap surfaced beside Dr. Ascleon during Direct Talk Mode.
_Avoid_: tooltip, summary box

**Detour**:
A live voice or text interruption initiated by the student mid-lecture that pauses the lecture at the exact millisecond, answers in Dr. Ascleon's voice, and resumes cleanly.
_Avoid_: side chat, popup Q&A

**Socratic Check-In**:
A proactive pause by Dr. Ascleon at a key clinical turning point in Direct Talk Mode to question the student and react before continuing, skippable via a Hands-free toggle.
_Avoid_: quiz card, forced popup
