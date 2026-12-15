# Ascleon AI Lecturer

Core domain vocabulary for Ascleon's interactive AI Lecturer experience, bridging the student's textbook study space and the guided 3D professor stage.

## Language

**Source Study**:
The student's active textbook or PDF document along with its indexed pages, topic structure, and exam-critical anchors.
_Avoid_: Source file, raw PDF, uploaded doc

**Lecture Scope**:
The explicit topic or page range locked by the student for a single lecture session.
_Avoid_: Page window, chapter filter, active range

**Lecture Beat**:
One atomic pedagogical teaching unit combining deep clinical explanation, synchronized visual cues, professor gesture cues, and optional interactive checks or notes.
_Avoid_: Section, slide, turn, chunk

**Lecture Stage**:
The unified teaching space combining Dr. Ascleon (the 3D professor) with a camera-directed, zoomable Lecture Board that both the professor and student can navigate freely.
_Avoid_: Right panel, infinite canvas, studio view

**Visual Exhibit**:
A single teaching visual placed on the Lecture Board, such as a handwritten whiteboard diagram, analogy comic, medical illustration, infographic chart, concept map, recap board, or checkpoint quiz.
_Avoid_: Node, widget, card, artifact

**Live Interlude**:
A temporary live conversational exchange where Dr. Ascleon pauses the planned lecture timeline to question the student or answer an interruption, then resumes smoothly without losing buffered beats.
_Avoid_: Detour mode, voice chat, interruption modal

**Lecture Session**:
A student's stateful walkthrough of one locked Lecture Scope, tracking progress, pauses, and interactive exchanges from scope selection through completion.
_Avoid_: Live run, playback instance, canvas state

**Preparation Lobby**:
The pre-lecture staging experience shown while a locked Lecture Scope preloads beats, narration, and Visual Exhibits, displaying platform tips and loading progress.
_Avoid_: Bootstrapping spinner, loading screen, prewarm state
