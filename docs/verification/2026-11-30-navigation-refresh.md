# DoctorCoach task-oriented navigation refresh

Source: existing main application shell, navigation mappings, premium home, and the owner's report of user difficulty locating features. The last seven days' pilot feedback endpoint returned no entries; the reported conversations are the motivation, not independently surveyed usage.

- Mobile: Home, Training, Progress, Library, Tools. Library retains three visible sibling destinations (exercise library, anatomy, videos). All original hash identifiers and permissions remain intact.
- Desktop: expose the seven existing main areas directly; Tools opens the searchable directory. Header search discovers the same task destinations in Hebrew and English, including common terms. Search indexes route labels, never personal records.
- Tools: grouped directory for training, progress, learning, personal file, team contact, account and authorized staff. Active workout is conditional. Staff shortcuts require verified access; no API authorization changes.
- Home: first useful action remains existing validated workout/onboarding flow. Reduce duplicate workout-start controls and place distinct high-value actions before secondary metrics. Staff see authorized task shortcuts first.
- Context navigation: clear parent links and selected sibling destinations; existing draft navigation guards remain. Route hashes and history preserved.
- Responsive styling uses existing theme tokens, RTL/LTR, explicit button labels and visible focus. Existing tour copy follows new layout.

Verification: existing unit suite passed before final home polish; final targeted tests, typecheck and narrow/wide browser navigation run included in dedicated workflow. Browser screenshots use synthetic data only. No production deployment or physical phone acceptance claimed.

First browser pass succeeded across Hebrew and English at 320, 390 and 1440 pixels, including search and authorization filtering. Review of the actual mobile screenshot revealed the grouped list still required excessive scrolling. The second iteration therefore opens a compact category grid first, reveals only the selected category, and keeps search global. Tests now explicitly exercise category selection and return navigation.
