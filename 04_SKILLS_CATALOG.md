# J.A.R.V.I.S. 5.0 — Skills Catalogue

This is a capability catalogue, not a claim that every item is already implemented. Each skill must have a registry entry, real adapter, permission scope, acceptance tests, availability state, and honest UI representation. A visible button without a working execution path does not count as a skill.

## Skill state vocabulary

- `IMPLEMENTED_TESTED`: actual implementation and tests pass.
- `IMPLEMENTED_LIMITED`: works within documented limitations.
- `CONFIGURATION_REQUIRED`: requires API key, account, provider, or user setup.
- `PERMISSION_REQUIRED`: user has not granted required scope.
- `HARDWARE_LIMITED`: requires hardware or device support unavailable on the current machine.
- `UNSUPPORTED`: no reliable implementation path exists in current platform/provider.
- `NOT_IMPLEMENTED`: planned but not built.
- `BLOCKED`: a specific dependency or defect prevents operation.

## A. Voice and conversation

1. Gemini Live bidirectional audio session.
2. Charon voice selection, validated against current Live model/API.
3. Microphone permission and visible listening indicator.
4. Push-to-talk.
5. Typed command fallback.
6. Streaming assistant audio.
7. User/assistant transcript synchronization.
8. Barge-in and interruption.
9. Stop-speaking command.
10. Cancel/pause/resume task commands.
11. Audio buffering and sequence recovery.
12. Session expiry/reconnection.
13. Text fallback on audio outage.
14. Conversation context and follow-up resolution.
15. Personality/tone controls.

Acceptance: no audio continues after cancellation beyond the bounded in-flight buffer; reconnect does not replay stale audio; Charon is voiceName, not modelId; no alternate speech provider is used.

## B. Central intelligence and task orchestration

16. Intent classification.
17. Task acceptance criteria extraction.
18. Risk/permission classification.
19. Goal decomposition.
20. Dependency DAG planning.
21. Specialist agent selection.
22. Parallel independent workers.
23. Single-writer locks and conflict detection.
24. Deadline/priority queue.
25. Durable task ledger.
26. Retry/backoff and circuit breaker.
27. Cancellation propagation.
28. Progress reporting from real task events.
29. Result aggregation and deduplication.
30. Four-gate task verification.
31. Task recovery after app restart.
32. Evidence and artifact cards.

Acceptance: a task can be resumed or reconciled after restart; concurrency respects limits; all result claims map to tool evidence; completion cannot be set before gates pass.

## C. Memory and knowledge

33. Working conversation context.
34. User-approved profile memory.
35. Project continuity memory.
36. Episodic task memory.
37. Semantic entity memory.
38. Incident memory.
39. Memory candidate capture.
40. Confidence/provenance tagging.
41. Duplicate detection.
42. Contradiction detection and user correction.
43. Secret filtering.
44. Retention controls.
45. View/edit/export/delete/disable memory.
46. Markdown note indexing.
47. Selected-folder indexing.
48. Incremental file change detection.
49. Stable graph node/edge IDs.
50. FTS search and relevance ranking.
51. Source-grounded answering.
52. Fly-to-source camera movement.
53. Live `remember that...` capture.
54. Graph consistency checks.

Acceptance: only selected sources are indexed; memory edits/deletions persist; source trace is available; secrets are absent from graph/logs; duplicate IDs do not occur.

## D. Knowledge Galaxy / UI

55. Galaxy fit/orbit/top view.
56. Node selection and neighbor highlighting.
57. Category filters and hub list.
58. Inspector/source panel.
59. Relation/path tracing.
60. Live graph updates.
61. Camera fly-to-source animation.
62. Real counts and connection status.
63. Reduced-motion mode.
64. Reduced-GPU/2D mode.
65. Search with keyboard navigation.
66. Responsive layout.
67. Reactor listening/thinking/executing/verifying/speaking states.
68. Workshop task board.
69. Agent activity view.
70. Evidence and artifact cards.
71. Verification gate display.
72. Activity/audit history.

Acceptance: visual state derives from real data; no fake metrics; low-power mode preserves core graph operations; screenshot's visual hierarchy remains recognizable.

## E. Windows and desktop

73. Launch approved applications.
74. Focus/switch/minimize/maximize windows.
75. Search files/folders.
76. Open files/folders with default or chosen app.
77. Copy/move/rename/create files.
78. Organize selected folders.
79. Preview file changes.
80. Undo/restore where available.
81. Read/write clipboard with permission.
82. Screenshot capture on request.
83. Screen OCR/vision with configured model.
84. Volume/media controls.
85. Supported display/system setting inspection.
86. CPU/RAM/disk/network/process monitoring.
87. Battery status when available.
88. Process stop with validation and confirmation where needed.
89. Allowlisted PowerShell/command execution.
90. Tray and global shortcuts.
91. Always-on-top floating orb/compact widget.
92. Windows startup option with explicit opt-in and visible control.

Acceptance: paths canonicalized; path traversal blocked; destructive actions previewed/confirmed; command arguments validated; actions logged; unauthorized scopes rejected.

## F. Internet, research, and documents

93. Web search through configured provider.
94. Open/read web pages.
95. Multi-source research.
96. Claim-to-source validation.
97. Publication date/freshness handling.
98. Summarize selected pages.
99. PDF/DOCX/XLSX/text file analysis.
100. OCR from user-selected image/screenshot.
101. Citation/source cards.
102. Research export to Markdown/PDF/documents where supported.
103. Calculator/unit conversion.
104. Currency conversion with date/source label.
105. Weather/time widgets or provider calls when configured.

Acceptance: never fabricate a source; distinguish source facts from inference; stale data is labeled; document answers include page/section references where available.

## G. Productivity and routines

106. Notes and voice captures.
107. To-do/task lists.
108. Timers/stopwatch/reminders.
109. Scheduled briefings.
110. Multi-app workspaces/routines.
111. Calendar read/create/update after authorized connection.
112. Email search/summary/draft after authorized connection.
113. External email send only after explicit confirmation.
114. Notification center.
115. Download/folder completion notifications when explicitly enabled.
116. User-defined voice shortcuts.

Acceptance: scheduled jobs persist/recover; account integrations are marked configuration-required until tested; sends/externals require confirmation.

## H. Software engineering

117. Inspect local project/repository.
118. Explain code and architecture.
119. Search symbols and references.
120. Create/edit files in approved workspace.
121. Generate patches/diffs.
122. Run tests/lint/build via allowlisted runner.
123. Debug logs/errors.
124. Code review.
125. Dependency/license/security checks.
126. Git status/diff/branch/commit operations when requested.
127. Start/stop development servers.
128. Isolated repair worktrees.
129. Regression test generation.
130. Staged self-update preparation.

Acceptance: all modifications show diffs; test output is captured; no deployment/publish/commit push without authorization; live app files are not patched in-place.

## I. Apps and MCP

131. MCP registry search/discovery.
132. Catalogue caching and refresh.
133. Server metadata/security review.
134. stdio transport if supported by selected SDK/runtime.
135. Streamable HTTP transport if supported by selected SDK/runtime.
136. Tool/resource/prompt enumeration.
137. Per-tool permission scopes.
138. Connect/disconnect/revoke.
139. Health checks.
140. Credential alias management.
141. App cards and search/filter.
142. Connector setup instructions.
143. Spotify connector if authorized/available.
144. YouTube/search/media connector if authorized/available.
145. Calendar/mail/storage/design connectors as enabled.

Acceptance: discovered does not mean connected; connected does not mean healthy; every tool is disabled until authorized; external descriptions and outputs are treated as untrusted.

## J. Reliability, privacy, and safety

146. Central permission manager.
147. Redacted audit log.
148. Secure credential vault.
149. Secret scanning in logs/prompts/memory.
150. Prompt injection boundary.
151. Input/output schema validation.
152. Tool sandbox/allowlist.
153. Emergency stop.
154. Crash recovery.
155. Database migrations/backups.
156. Restore verification.
157. Incident capture.
158. Hypothesis vs verified fix lifecycle.
159. Automatic regression linkage.
160. Staged update and rollback.
161. Provider circuit breakers.
162. Resource-aware scheduling.
163. Accessibility and reduced motion.

Acceptance: permissions cannot be bypassed by model instructions; secret scans pass; recovery procedure is tested; verified fix has repeatable evidence.

## K. Skills intentionally excluded or constrained

- No unrestricted arbitrary administrator shell.
- No silent deletion/wipe or destructive system maintenance.
- No credential extraction or password collection.
- No covert microphone/camera use or hidden surveillance.
- No automatic installation of arbitrary MCP servers or binaries.
- No automatic external message sending, posting, purchases, or publishing.
- No claim of access to arbitrary device hardware without a compatible API/driver/permission.
- No unverified “self-modification” of live code.

These are trust and reliability boundaries, not excuses to avoid building useful authorized functionality.
