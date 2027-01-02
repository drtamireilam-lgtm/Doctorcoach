# DoctorCoach 6.0 | Voice reports during a workout

## 28 December 2026 | Repetitions followed by a personal effort report

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ea0dbce309362ceca57f3a3e1e91f2278ca2346d) · [Draft #158 and CI](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Parent checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52369170629)

Cloudflare reported isolated LAB v190 at 100% (b21c4716, including #140). Main was at 748e9ff6. All seven workflows passed on the previous candidate 76990905.

### Reproduction

In a repetition exercise, the previous parser rejected both “100 קילו ל-8, יצא לי RPE 6” and “100 kg for 8, my RPE was 6”. Adding “חזרות” or “reps” after 8 made the same reports work. All three new regression cases failed on the parent. The short count rule now accepts the same personal report cues as the multiplication form. It leaves the entire effort clause in place for validation.

### Synthetic checks

From apps/doctorcoach-standalone, `node --test tests/set-dictation.test.mjs tests/smart-sync-16.test.mjs` passed 180 tests. After adding reserve and ambiguity assertions, all 91 dictation tests passed.

- With a target of RPE 8 and eight repetitions at 100 kg, actual RPE 6 suggested 105 kg. A correction to RPE 9 suggested 97.5 kg. RIR 2 gave RPE 8 and 100 kg. These examples use no plate rounding. A manual 101.25 kg stayed unchanged throughout.
- Both languages covered spoken numbers split across transcript segments and an explicit reserve count. An incomplete report, a goal, conflicting scores, extra pain data, missing mass units, fractional repetitions and the same short form in timed exercises remained blocked.

### Acceptance still open

These were synthetic transcripts. No physical iPhone or Android, live microphone or dedicated external-provider account was available. On a matching approved LAB build, check HE and EN recognition with a pause before the score, correct it by hand, deny microphone access and complete the same set manually. Confirm the saved effort and manual next weight after reopening history. The deployed v190 baseline does not include this change.

## 29 December 2026 | Pause before the effort label

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/c4c617b42ee6e613686b66b2ebc4eec78821c936) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

Cloudflare reported isolated LAB v190 at 100% (b21c4716, including #140). Main was unchanged at 748e9ff6. Five PR and two push workflows passed on d96b2b4c.

Six synthetic cases failed on that parent. In a repetition exercise, “מאה קילו לשמונה, באר פי אי שש” and “one hundred kilos for eight, at an RPE of six” failed with the pause inserted. The same issue affected multiplication notation and a sentence break after explicit repetitions. The parser now checks the separator together with the connector and rating label. It leaves numbers and competing fields intact for validation.

All 99 tests in `node --test tests/set-dictation.test.mjs` passed locally. With 100 kg × 8 and target 8, RPE 6 suggested 105 kg. Correcting to RIR 1 (RPE 9) suggested 97.5 kg in continuous mode. A manual 96.375 kg remained unchanged. Decimal reserves and pound conversion passed. Timed shorthand, incomplete labels, conflicting scores, goals, extra pain data and fractional reps stayed blocked.

These are parser and load model results. The physical devices, microphone, provider and matching LAB build listed above remain unavailable for acceptance. No deployment.

## 2026-12-29 | Reporting how a completed set felt

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/b42858fdfe2f2cd14d9c4297d530ff7a29b33e2d) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

On [5bc8789d](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/5bc8789d2049091e7e3ccf40390437aa4fd36630), three focused tests failed. The parser treated “עשיתי 100 קילו 8 חזרות וזה הרגיש כמו RPE שש” and “100 kg for eight reps, felt like an RPE of six” as ambiguous. The new wording only connects a complete load and count to an explicit RPE or RIR label. Short counts still require repetition mode. Unlabelled numbers, goals, negation, competing scores, missing units and extra pain details in these phrases remain blocked.

All 101 local tests passed with `node --test tests/set-dictation.test.mjs` from the standalone app. At 100 kg × 8 with target 8, correcting actual RPE from 6 to 9 changed the continuous suggestion from 105 to 97.5 kg. RIR 2 returned 100 kg. The target stayed 8 and manual 101.25 kg survived each case.

Synthetic transcripts and model checks only. The isolated LAB still served v190 (b21c4716). No connected physical iPhone or Android, microphone or test speech service was available to verify live recognition. No deployment.

## 29 December 2026 | Interrupted ratings in timed sets

[Parser and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e1b26747c39d875e759b7da6f484704151888fa1) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52528859657)

On 4f45a2f7 an interrupted “0 kg 1 minute:05 RPE” produced a complete review with 60 seconds and RPE 5. “0 קילו שתי דקות 5 אר פי אי” produced 120 seconds and RPE 5. In both, the number could be seconds and the speaker had yet to supply the rating. Adding an explicit seconds unit after an automatically inserted comma could also make a correct report fail.

- Require clarification when an unmarked count follows whole minutes and precedes RPE or RIR. A rating first (“1 minute RPE 7”), a connector (“1 minute at 7 RPE”) or a duration with explicit seconds (“1 minute, 5 seconds RPE 7”) resolves the ambiguity. The latter gives 65 seconds at RPE 7. A detached decimal, invalid seconds or competing measurements still fail.
- Synthetic HE and EN transcripts, including simulated interim and final speech segments. Seven ambiguous examples reproduced in both time modes and six complete reports failed before the fix. All 189 assertions across eight selected tests passed in a hosted JavaScript simulation using the parser and recognition helpers. The full regression suite and build run in CI.
- Isolated LAB v190 (b21c4716 including #140) still served 100%. Main was 748e9ff6. No merge or deployment. Physical iPhone and Android capture, microphone denial and manual fallback on the matching signed-in build remain open without connected phones or an approved matching deployment. External account and Google Calendar acceptance still need dedicated test accounts. Hold pilot expansion.

## 29 December 2026 | Browser dictation after a workout interruption

[Code and mobile regression](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/731b8ef782facc9125782038e54402749c043feb) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

At 7186bc7e, a trainee could check browser speech consent, collapse the exercise without starting speech and reopen it with the provider button still enabled. The idle guard returned before clearing unused consent. Starting speech still required a button press. No automatic recording was observed.

- A hosted JavaScript simulation of the component handlers retained idle consent on collapse, hidden visibility and pagehide before the change. All three now clear it, while toggling an unrelated section leaves it unchanged. The provider start handler also checks that the editor is visible. Choosing keyboard entry or moving to value review clears the unused selection.
- The built mobile test replaces both speech constructors in the test document. It preserves a typed weight across exercise collapse, requires renewed consent, simulates a single denied start, and checks manual review of 60 kg, 10 reps and actual RPE 6. Leaving the review without confirming must produce no training PATCH, version change or result change. The normal manual workout then continues. See the draft for results by engine and language.
- Isolated LAB v190 at 100% (b21c4716 including #140), main 748e9ff6 at preflight. No deployment. Test constructors do not access a microphone or contact a provider. Physical iPhone and Android permission prompts, keyboard dictation, real speech recognition, external sign-in and calendar still require connected devices, dedicated test accounts and a matching approved LAB build.

The [first Hebrew WebKit run](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52625299955/job/162852465880#step:8:1) on 637cf883 passed the speech scenario and first-set corrections. The renderer then crashed during the second set. DOM reads in two failure handlers masked the original error. A simulated rejected read reproduced the masking. The pilot now records renderer crashes and keeps the original exception when a diagnostic read fails. No workout assertions were removed. The cause of the renderer crash remains unknown. Check the subsequent linked run separately.

## 30 December 2026 | Explicit actual effort in short reports

[Parser and regression tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/890ffa60cff8256eca0c215c335659d717e3e2e4) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

At 3ef573c3, “100 קילו ל-8, בפועל RIR 2” and “100 kg × 8, actual RPE 9” failed before review. The parser recognized the explicit effort cue with a full repetition label but did not use it to identify a short count. It now checks for an RPE or RIR label after the cue, keeping the complete clause for ambiguity checks.

A hosted JavaScript simulation of the parser and number helpers reproduced ten rejected synthetic transcripts. All ten reached the expected review values after the change, including half steps. The same transcripts remained blocked for seconds and minutes. Extra scores, goals, pain entries, missing labels and unfinished corrections remain separate from valid reports.

The bilingual regressions check a target of 8 with eight reps at 100 kg. Actual RPE 6 suggests 105 kg, a correction to 9 suggests 97.5 kg, and RIR 2 gives RPE 8 and 100 kg with continuous adjustment. The manual next weight of 101.25 kg stays intact. See draft checks for commit-specific results.

Cloudflare reported isolated LAB v190 at 100% (b21c4716) before the change. No deployment. On a matching approved LAB build, speak each example on iPhone and Android, pause before the score, check the review and edit the transcription by keyboard before confirming. Physical devices, real microphones and dedicated external test accounts were unavailable.

## 30 December 2026 | Missing final words in a voice report

[Editor and mobile regression](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e8c49746d880d604928b34dc7f5a1fe4c2c2dc13) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

On d086ecae, a simulated recognizer returned final “100 kg 8 reps RPE 6” and interim “and a half”, then ended. The editor discarded the interim words without a notice. The remaining text parsed as 6, while the complete report parsed as 6.5. The same difference occurred in Hebrew with “וחצי”. Saving still required explicit confirmation.

The editor warns near the transcript and again beside the values if speech ends with unresolved words. Only final text enters the transcript. A late callback cannot change the review. The warning clears on keyboard editing or when the engine finalizes the pending words during the same recording. A new recording cannot silently clear an earlier gap in retained text.

A hosted JavaScript simulation ran the extracted handlers and recognition helper with synthetic events. Compared with the parent, the warning state now distinguishes early end, removal of interim results, error and retry from a clean report or a finalized half step. Final text stayed unchanged in all six cases. The mobile fixture checks both languages, late callbacks, keyboard correction, normal finalization and no write before confirmation. See the draft for results on the tested commit.

Physical check still needed on iPhone and Android with a dedicated test account and matching approved build. Pause after the whole rating, finish the half step and stop dictation. Compare the transcript with the review. If the engine sends an interim suffix but no final one, check the warning and correct the text manually. Words never emitted by the recognizer cannot be detected here. No physical devices or live speech provider were used. Isolated LAB still served v190 (b21c4716) before the change.

## 30 December 2026 | Effort after a sentence break in a single set

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/1ddfc8f0715cd14af3750c7d4f58a721e7fd20a7) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

On 54124ab2 the parser accepted “100kgx8, RPE 6” but rejected “100kgx8. RPE 6” and “מאה קילו כפול שמונה. אר פי אי שש”. The recognizer can finalize the repetition count before the rating. The parser now accepts a period followed by whitespace and an effort label after a mass and multiplication expression. The rating still needs a valid value. Fractional repetitions, competing ratings, target labels, extra pain data and incomplete reports remain blocked.

Three new cases failed on the parent. All 221 tests passed locally on Node 24.24.0 with `node --test tests/set-dictation.test.mjs tests/smart-sync-16.test.mjs`. With a target of 8, actual RPE 6 produced 105 kg and a correction to RIR 1 (RPE 9) produced 97.5 kg without plate rounding. The manual choice of 96.375 kg stayed unchanged. Synthetic final speech segments with half a rep in reserve produced RPE 9.5. Interim speech alone could not complete the report.

Physical acceptance remains open. On an approved matching build, use a test account on iPhone and Android, pause after the count in each language, check the review before saving and verify keyboard correction with the microphone denied. No physical devices or live recognition provider were available. Isolated LAB still served v190 (b21c4716).

## 30 December 2026 | Spoken RIR with no leading zero

[Code and tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/757f5af7ef02bdd53bc21ee144c1a1abe050e0e6) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/6c44c3ef869eaf5afe906bb843071fc511227ab7) · [Hosted checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

The parser accepted “RIR 0.5” but rejected “RIR point five” and “אר אי אר נקודה חמש” in otherwise complete repetition reports. Both language tests failed on the parent. The parser now recognizes this half only with an explicit reserve label and a complete phrase. The tests cover a pause between the decimal word and the final digit, personal reports with a numeric digit, manual entry of 0.5, and rejection of competing effort, targets, pain and incomplete numbers.

All 225 local dictation and sync tests passed on Node 24.24.0. In the synthetic bench example (100 kg × 8, target 8), correcting actual RPE 6 to RIR 0.5 (RPE 9.5) changed the continuous suggestion from 105 to 96.25 kg. A manual 96.375 kg choice and the target stayed unchanged.

LAB remained v190 (b21c4716). Only synthetic transcript events and local calculation were exercised here. On a matching approved build, repeat in Hebrew and English on physical iPhone and Android with test accounts. Pause after “point” or “נקודה”, confirm that review waits for the final digit, then deny microphone access and repeat manually. No physical devices or live recognition provider were available.

## 30 December 2026 | Keyboard reporting when speech APIs are blocked

[Fix 91216b44](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/91216b4418063250244e8b2b0ae2de2ce0ac6f2a) on [e1bb6be9](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e1bb6be998231299e845cb7482734131656fa31e) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

The workout editor checks speech support on opening, before a microphone action. A simulated SecurityError while reading either browser constructor escaped that check. A throwing availability getter could also prevent inspection of a working local engine. All eight HE/EN cases failed on the parent. The shared discovery function now reads each property separately and checks availability inside the engine's error boundary. A local engine still requires explicit local capability and successful local mode verification. No microphone starts on discovery and browser speech still requires consent.

All 129 local set and consultation dictation tests passed on Node 24.24.0. The Chromium mobile fixture blocks both properties before opening the editor. It checks keyboard focus, typed text after a failed local start, no provider option, review of 100 kg × 8 at actual RPE 6 and discard without a write. See the draft for browser results.

The tests inject unavailable APIs and use synthetic reports. They do not measure microphone access, OS keyboard dictation or external provider behavior. Repeat on physical iPhone and Android with dedicated test accounts and an approved matching build, including denial of microphone permission and editing before confirmation. Isolated LAB remained v190.

## 30 December 2026 | Explicit actual RPE in a short personal report

[Fix 9b784947](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9b784947432f077912242f8e85bd9df1b2fd78d6) on [b9bd8f36](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/b9bd8f36dbf562741e0cf70f4dd6964e9a336897) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

The editor rejected “100 קילו 8 חזרות, ה-RPE בפועל: 6” and “100 kg 8 reps, my actual RPE: 6” as ambiguous. The parser now recognizes those labels without a verb. It keeps the explicit actual marker with the rating and still rejects a competing target, pain score, second rating or incomplete result.

Five new regressions failed on the parent. All 127 set dictation tests passed locally on Node 24.24.0. With 100 kg × 8 and target 8, correcting actual RPE from 6 to 9 changed the automatic next set from 105 to 97.5 kg. A manual 96.375 kg remained unchanged. The Chromium fixture checks that a report with a competing target cannot be applied, then reviews 9 without writing and corrects it to 6 before confirmation. See the draft for results.

Synthetic text and browser emulation cannot verify physical keyboard dictation or microphone accuracy. Test both languages on iPhone and Android with a matching approved LAB build and dedicated test accounts. No physical devices or live providers were available. Isolated LAB remained v190.

## 31 December 2026 | Personal English RPE and RIR labels

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/46790a5f7382ba3814ee3921ba72150413e5602c) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/23759f6fd9b98da446e781d44601e1e089115799) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

“100 kg 8 reps, my RPE: 6” could not reach review, although “100 קילו 8 חזרות, ה-RPE שלי: 6” worked. The English label required an extra “actual” or a verb. The parser now accepts “my RPE” and “my RIR” with a score. A separate target, pain value, second rating or missing result still prevents review.

On 23759f6f, four focused cases failed and the Hebrew control passed. All 242 local set dictation and sync tests passed after the change (Node 24.24.0). With target 8, 100 kg × 8 at RPE 6 suggested 105 kg. Correcting to RIR 1 suggested 97.5 kg and left a manual 96.375 kg untouched. The Chromium scenario checks for a competing target, then reviews 9 and edits it to 6 before the first write.

LAB remained v190 (b21c4716). These checks use synthetic transcripts. Acceptance on physical iPhone and Android with OS dictation and provider recognition requires a matching approved LAB build, devices and dedicated test accounts.

## 31 December 2026 | Half a rep in reserve in a personal report

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/87ea7cd866cb417ccd50ec4bd0258f9d4b8b574a) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ee6d8c9cf8af8f8acc279e8b88add045510743b7) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

“100 קילו לשמונה, ה־RIR שלי היה חצי” and “100kgx8 my RIR was half” both failed as ambiguous on ee6d8c9c. The parser recognized “RIR half” separately and left the personal wording unmatched. The same rating rule now handles “half”, “חצי” and “point five” with a full RIR label in a repetition set. A partial report, a competing rating, a target, a pain score or a ten-point denominator still blocks review.

Both language regressions failed before the fix and the rejection checks passed. After the fix, all 290 local tests across set dictation, consultation dictation and smart-sync-16 passed on Node 24.24.0. With 100 kg × 8 and target 8, the corrected actual RPE was 9.5. The automatic draft changed from 105 to 96.25 kg and a manual 96.375 kg stayed unchanged.

Synthetic transcripts and draft calculations only. Isolated LAB remained v190 (b21c4716). Real microphone recognition, OS keyboard dictation and provider behavior on physical iPhone and Android still require a matching approved build, devices and test accounts.

## 31 December 2026 | An interim half step disappears as the first result becomes final

[Code and mobile regression](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a1cadb5e8891f16c614b116d43b042b5b74ec2ab) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/92852cd8b7c335e14a6431877b1287881f5ba5ca) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

Simulate two interim results, “100 קילו 8 חזרות RPE 6” and “וחצי”, or “100 kg 8 reps RPE 6” and “and a half”. Next finalize only the first result and drop the second or return a blank final. On 92852cd8 the new final cleared the incomplete speech warning. Review showed 6 even though the earlier full phrase meant 6.5. Confirmation was always required.

The workout editor now tracks interim words by result index within each recording. A missing or empty final leaves a warning at both transcription and review. A complete final at each index or an exact merge into one final resolves it. Rephrased merges can still prompt a conservative warning. No interim text goes into the set. Keyboard correction remains available.

Six of twelve synthetic HE/EN handler cases failed on the parent. After the fix all twelve passed, including a late callback after end, a subsequent final during recording and a merged final. Together with the set and consultation dictation suites, 153 local checks passed on Node 24.24.0. The mobile browser regression in scripts/local-dictation-recovery.mjs checks both screens and the unchanged write count in checkSpokenEffort.

Isolated LAB v190 (b21c4716) does not contain this candidate. Physical iPhone and Android devices, a matching approved build and dedicated test accounts were unavailable. Real microphone and keyboard dictation and provider behavior remain unverified.

## 1 January 2027 | Shortened final result at the same speech index

[Fix and tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e9bb6f983204815521fed10f0879c895f435c3b9) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

Isolated LAB v190 (b21c4716, including #140) served 100%. Main was 748e9ff6. All seven workflows passed on [25c67c83](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/25c67c83971d487d378bb846f295c229f114454f).

1. Send one interim result containing “100 kg 8 reps RPE 6 and a half” or “100 קילו 8 חזרות RPE 6 וחצי”. Finalize only the prefix through 6 at the same index. The earlier index check dropped the warning even when the final rating lost half a point. RIR 1.5 becoming RIR 1 also changed the interpreted effort.
2. The workout reader now flags a shortened prefix with missing letters or digits, even after an intermediate revision. It ignores case and trailing punctuation. A later complete final can resolve the warning. Only final text enters the transcript. A legitimate shortening may also prompt review. The check cannot detect words the recognizer never emitted or every paraphrase.
3. At 100 kg × 8 with target 8, correcting 6 to 6.5 changes the continuous suggestion from 105 to 103.75 kg. Correcting RIR 1 to 1.5 changes it from 97.5 to 98.75 kg. The manual choice of 96.375 kg and target 8 stayed unchanged.

Four of 14 synthetic component handler scenarios missed the warning on the parent. All 14 passed after the change. Twelve new shortening checks failed with the original logic extracted into the reader. On Node 24.24.0, all 156 set and 7 consultation dictation tests passed after the fix. Run `node --test tests/set-dictation.test.mjs tests/consultation-dictation.test.mjs` in the standalone app. The mobile browser fixture checks the warning at transcription and review and verifies no write before confirmation.

Physical iPhone and Android devices, a matching approved LAB build and dedicated test accounts were unavailable. Use both languages to repeat the pause before the fraction, verify keyboard correction and compare the saved set with history. Real microphone, keyboard dictation and external recognition remain unverified.

## 1 January 2027 | Decimal loss during workout dictation

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/feb7c350cfb0e127884885a0e5a141357250af91) on 30b91448, based on isolated LAB v190 (b21c4716).

A synthetic recognizer first reported “12.5 kg 8 reps RPE 6” and finalized “125 kg, 8 reps, RPE 6.” The same issue reproduced with “12,5 קילו” becoming “125 קילו”. Both weights passed validation. The parent showed the final number without a warning and allowed the usual confirmation. No automatic save or real incident was observed.

- The reader compares matching prefixes across interim and final speech results. It flags a decimal that becomes a joined integer or loses its fraction, including in RPE or RIR. Only final text enters the transcript. The app never substitutes the earlier value.
- On a flagged report, check the displayed values before confirming. The checkbox resets on each review, including after keyboard edits. Clearing the transcript starts a fresh report. A deliberate revision may also prompt a check.
- This cannot catch errors with no interim decimal, an earlier change in wording, or speech already converted to text by the keyboard. Always compare the review with the performed set.

Local Node 24.24.0 simulations of the recognition and apply handlers reproduced both tenfold cases on the parent. After the fix, neither reached the save callback before the extra check. All 176 tests passed with `node --test tests/set-dictation.test.mjs tests/consultation-dictation.test.mjs`, including 13 new tests. The Chromium fixture in `scripts/local-dictation-recovery.mjs` uses synthetic speech in both languages to check the warning, disabled confirmation, correction to 12.5 kg and zero writes during review.

Physical iPhone and Android devices, a matching approved LAB build and dedicated test accounts were unavailable. Real speech providers, microphone and keyboard dictation remain unverified. On each device use a fictional set, check the displayed load before confirming and compare the saved value with history.

## 1 January 2027 | Reworded loads and completed workout history

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/1dcd7c91e16496deb94d36b72710b0e168eba934) on 1f7e184c, based on isolated LAB v190 (b21c4716).

The prefix check missed “I lifted twelve point five kilos” or “הרמתי שתיים עשרה נקודה חמש קילו” when the same synthetic result became 125 kg. A reordered rep count and a leading decimal such as .5 becoming 5 could also hide the change.

The reader now remembers a single explicitly labelled fractional load for the recording and checks a later integer in the same unit, even if the opening words change. Revisions can omit the unit temporarily. The number serves only to request review. Neither the saved weight nor the next recommendation comes from interim speech. Multiple competing loads, missing interim evidence and keyboard-only dictation still require manual review.

Nine positive cases reproduced on the parent. All 186 local Node 24.24.0 tests passed after the change with `node --test tests/set-dictation.test.mjs tests/consultation-dictation.test.mjs`. Controls include corrected finals, unrelated values and other units. The expanded Chromium test uses a three-set workout, simulates rewording on set three and checks that keyboard correction, explicit confirmation and completion leave a single matching history entry after reload. See the draft for CI results.

Physical iPhone and Android devices, a matching approved LAB build and dedicated test accounts were unavailable. Real speech and keyboard providers remain unverified. On each device use fictional values and compare the load, repetitions and actual effort with the reopened history.

## 1 January 2027 | Half a rep in reserve misheard as five

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/1ce80a3b0ac2edfee4cdf070e0a0ff15c210a586) on 0a8afbd2, based on isolated LAB v190 (b21c4716).

For a synthetic set of 100 kg × 8, interim RIR 0.5 becoming RIR 5 left a valid final transcript and no warning. Actual RPE changed from 9.5 to 5. The latter was outside the range for a next-set estimate. The prefix comparison missed the leading zero, spoken halves, and changes of wording before the rating.

The reader compares a single explicit RIR or RPE score across revisions on the same scale. Only the final words reach review. A suspected lost fraction prompts an extra check before confirmation. An exactly shortened spoken suffix retains the existing incomplete-report warning. No automatic correction is made. Unlabelled phrases, competing scores, keyboard-only input and speech without interim results still need manual verification.

- Run `node --test tests/set-dictation.test.mjs tests/consultation-dictation.test.mjs`. Ten cases failed on the parent. All 197 tests passed locally after the change on Node 24.24.0. Correcting to RIR 0.5 gave 96.25 kg with target 8 and rounding disabled. An existing manual 96.375 kg stayed manual. The separate database-backed set-load suite needs store modules and migrations absent locally and is covered by the standalone CI suite.
- The Chromium scenario in `scripts/local-dictation-recovery.mjs` now simulates half becoming five, checks disabled confirmation for actual RPE 5, edits the transcript to RIR 0.5 and checks actual RPE 9.5 with no writes during review. Local syntax passed. Browser execution runs in CI.
- Physical iPhone and Android devices, a matching approved LAB build and dedicated test accounts were unavailable. Real speech providers and keyboard dictation remain unverified. On each device compare the spoken and reviewed reserve, then check the next suggestion and a manually chosen weight in separate synthetic sets.

## 1 January 2027 | Personal effort reports losing a half step

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4acb32e6c56d875b024b7a3a2f02dcfcab8b1bb1) on 9ef8df51, based on isolated LAB v190 (b21c4716).

A simulated interim “my actual RPE was eight and a half” or “ה-RPE שלי בפועל היה שמונה וחצי” became RPE 8 without a decimal warning. Both versions parsed successfully at review. For 100 kg × 8 with target 8 and rounding disabled, the revised transcript suggested 100 kg. Correcting it to 8.5 suggested 98.75 kg. A manual next load of 96.375 kg stayed manual. A separate reserve example changed actual RPE from 9.5 to 5 when half a rep in reserve became five.

The reader still accepts direct labelled scores in partial speech. For a personal clause, a trailing label or a natural reserve phrase, it can also compare a complete report using the existing set parser and the exercise units. It keeps RIR and RPE distinct. Only finalized text enters the editor. The trainee checks the values before applying them. The app does not restore an interim score automatically.

- Ten bilingual revision cases reproduced on the parent. Two more cases for per-side pounds and timed sets failed with a rep-only prototype. After the fix, 390 local checks passed across set dictation, consultation dictation and workout sync, plus one targeted next-load test. The browser script passed syntax checking. See the draft for CI evidence.
- The Chromium scenario simulates a revised personal rating and verifies that confirmation stays disabled until the values are checked, including after keyboard correction, with no writes during review.
- A missing interim result, an incomplete personal clause or direct keyboard input may not give enough evidence to flag a change. Check the reviewed numbers manually. No physical iPhone, Android or live speech service was available. Real-device verification needs a matching approved build and dedicated test accounts.

## 1 January 2027 | Tenfold changes to a labelled weight

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/7f42e000ee3c191084737561dbfaaf19a4d95979) on 3d8a8d03, based on isolated LAB v190 (b21c4716).

A synthetic interim “משקל 12 וחצי 8 חזרות RPE 6” or “weight twelve point five 8 reps RPE 6” became 125 kg, 8 reps, RPE 6. Both reports were valid, and the previous reader missed the tenfold difference when the recognizer added a unit or reordered the fields. The ordinary review screen still appeared, but the additional decimal check was missing. No live incident is inferred.

The reader compares a single labelled load or a complete validated set in its original unit, before pound conversion. An omitted unit uses the exercise display preference when allowed. Only final text enters the editor. A suspected lost fraction requires explicit review, including after a keyboard correction. No interim weight is applied automatically.

- Ten synthetic cases failed on the parent. After the fix, 402 local set dictation, consultation dictation and sync checks passed, including display units, split results, timed sets, competing values and per-side pounds. The separate target 8 / actual 6 preview passed in isolation. The local checkout lacks the full platform database fixture dependencies. See draft #158 for full CI and build results.
- The bilingual browser regression uses simulated speech. Check that 125 kg needs explicit review, that editing it back to 12.5 kg requires a fresh check and that neither review writes a set.
- With no usable interim value or with direct keyboard dictation the comparison may be unavailable. Review the displayed numbers. Physical iPhone and Android microphones and live provider recognition remain open pending devices, dedicated test identities and a matching approved environment.

## 1 January 2027 | A shifted decimal between two fractional weights

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/7afad28e480c4104962fff4e6b760a818c5f6f2c) on 330904dc, based on isolated LAB v190 (b21c4716).

A simulated interim report of 1.25 kg, 8 reps at RPE 6 became 12.5 kg in the final transcript. Both reports parsed successfully. The normal review was available, but the additional decimal confirmation was missing because the revised weight was still fractional. The same issue occurred in reverse, including 102.5 kg becoming 10.25 kg. These are synthetic reproductions.

The reader compares significant digits on different readings of a single weight in the same unit, before conversion. It retains the earlier fractional reading for comparison through a risky interim revision. Only the final words reach the editor. If the recognizer restores the original value before finishing, the extra check clears. A manual edit after a warning still requires reviewing the edited numbers.

- All nine new tests failed on the parent. All 412 focused local tests passed on Node 24.24.0, including dictation, sync, a target 8 / actual 6 preview and preservation of a manually selected next load. Cases include Hebrew, English, decimal commas, spoken digits, field reordering, split results, timed sets and per-side pounds.
- The mobile browser fixture checks 1.25 → 12.5 kg with simulated speech, explicit review, keyboard correction and no set write. Syntax passed locally. Playwright runs in CI, linked in draft #158.
- This check needs a usable interim fractional weight. It cannot verify final-only speech or keyboard dictation. Physical microphones and live recognition remain open pending iPhone and Android devices, dedicated test identities and a matching approved environment. No deployment.

## 2 January 2027 | RIR and RPE switched during speech recognition

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9f3f9c6171e310129de5d5729f6e477423230e19) on 3fc37ab7, isolated LAB v190 baseline b21c4716.

- Reproduced with simulated recognition events in Hebrew and English. An interim report of 100 kg × 8 with two reps in reserve became RPE 2 in the final words. Both reports parsed, but actual effort changed from RPE 8 to 2 with no warning about the switch. With target 8 the local preview changed from 100 kg to no suggestion. No live recognition incident was observed.
- Within one recording, compare interim and revised effort on the same RPE scale. If the scale changes and the values differ, display a bilingual warning in the editor and review screen. Keep the final wording, allow a keyboard correction and require an explicit check before enabling confirmation. Equivalent RIR 2 and RPE 8 need no additional check. Clearing the transcript starts a new report.
- All 420 local Node tests for set dictation, consultation dictation and workout sync passed. Coverage includes repeated revisions, split segments, timed sets, rewording, restored effort and simultaneous decimal loss. The separate database-backed load suite needs the full project in CI because the local scratch copy lacks care-store.ts.
- Mobile Chromium uses simulated recognition with a disposable workout. Review the final RPE 2, verify confirmation is disabled, correct by keyboard to two reps in reserve and verify RPE 8. The check must enable confirmation without any workout write. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI evidence.
- The check requires a comparable interim score. Final-only speech and keyboard dictation have no recognition history to compare. Physical microphones, provider behavior and keyboard dictation on iPhone and Android remain open pending dedicated devices, test accounts and an approved matching environment.

## 2 January 2027 | Changed weight unit in the final transcript

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/3d5ce1a80807a50a65321b67cb89675f31e99187) on 52e8d19d, isolated LAB v190 baseline b21c4716.

- Simulated speech in Hebrew and English changed 100 lb to 100 kg during one recording. Both reports were valid, and the previous review screen had no specific warning. At eight reps, actual RPE 6 and target 8, the unrounded next load preview changed from 47.6272 kg to 105 kg. No live recognition incident was observed.
- When a previous interim result specified a weight unit, compare the revised load in kg. A different unit and a different mass require an explicit check on the review screen. This includes a lost unit when a labelled weight inherits the display unit. Only the final words enter the editor. Typing a correction requires another review. Clearing the transcript resets the check.
- 430 focused local Node tests passed. The ten new tests cover both directions, unit omission, timed and per-side reports, repeated and split revisions, simultaneous scale changes, equivalent conversions, manual next-set preservation and keyboard correction. The mobile fixture passed syntax validation.
- Mobile Chromium uses simulated recognition and a disposable workout in each language. Confirm that 100 kg remains blocked until checked, edit back to 100 lb, verify 45.3592 kg on screen and check again. No set may be written before confirmation. CI evidence is linked from [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158).
- This comparison requires an explicit earlier unit in the same recognition session. Final-only input and keyboard dictation have no interim speech evidence. Dedicated iPhone and Android devices, live microphones, external providers and signed-in testing on a matching approved LAB build remain unavailable.

## 2 January 2027 | Weight per side versus total weight

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/6e7bb6cb22bf0da7ea2a40b7394cf74abd8dc250) on aacaf62d, isolated LAB v190 baseline b21c4716.

- Reproduced in simulated Hebrew and English speech. For a total-load exercise, “20 kg per side” was rejected when present in the final report. When the recognizer dropped “per side”, “20 kg” instead passed review without a specific warning. The reverse happened when “total” disappeared on a per-side exercise. No live incident was observed.
- During a recording, remember if a spoken weight explicitly contradicted the exercise setting. Warn in the transcript and review screens, name the expected entry and require an explicit check before applying. Editing requires rechecking. Clearing the transcript resets the check. A conflicting final qualifier is still rejected. The app never doubles or halves the load on its own.
- Seven new conflict cases lacked the warning flag on the parent. The nine new tests also cover matching or absent qualifiers and a typed correction. At eight reps, RPE 6 and target 8, editing 20 kg to a user-specified 40 kg total changed the unrounded preview from 21 to 42 kg. A manual 37.125 kg next set stayed unchanged.
- All 259 local Node tests in set-dictation and consultation-dictation passed. The browser fixture passed syntax validation. The separate set-load suite needs platform stores and migrations missing from the local checkout. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for full CI and the 390 × 844 Chromium checks with simulated speech, manual correction and zero writes before confirmation.
- Final-only dictation provides no earlier qualifier to compare. Physical iPhone and Android microphones, keyboard dictation and provider recognition remain open pending devices, dedicated test identities and a matching approved environment. No live changes.

## 2 January 2027 | Seconds and minutes in a timed set

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/81b85469bdb5d9a5c7cf9f7df005333c6abe98a2) on 282406e7, isolated LAB v190 baseline b21c4716.

- Reproduced with simulated speech. In English, “0 kg 2 seconds RPE 6” became “0 kg 2 minutes RPE 6”. The Hebrew case changed in the opposite direction. Both 2 and 120 seconds passed parsing, with all earlier warning flags false. The ordinary confirmation step still applied. No live incident was observed.
- When a recording switches between a single seconds unit and a single minutes unit, compare durations in seconds. Require an explicit check when the duration changes. Only the final words enter the editor. Editing requires rechecking, and clearing the transcript resets the warning. A conversion such as 120 seconds to two minutes needs no additional check.
- Local Node 24 passed 261 set dictation tests and seven consultation dictation tests. Nine new cases cover Hebrew and English, split and repeated results, changes alongside RIR, equivalent conversions and a return to the original duration. The mobile browser script passed syntax validation.
- The 390 × 844 Chromium fixture uses simulated speech and a disposable workout. Review 120 seconds, edit back to two seconds, check again, and verify zero writes before confirmation and exactly one corrected set after it. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI results.
- This check needs an earlier explicit duration from the same recording. It excludes compound minutes-plus-seconds phrases, final-only recognition and keyboard-only input. Physical iPhone and Android microphones, live speech services, sign-in and calendar flows remain open pending devices, dedicated test identities and a matching approved environment. No deployment.

## 2 January 2027 | An effort target becomes an actual rating during dictation

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/be600eb1ae84f32233cd517bdc3c6b5ea7adceed) on 6eb3d725, isolated LAB v190 baseline b21c4716.

- Reproduced in synthetic Hebrew and English recognition events. The interim “100 kg 8 reps target RPE 8” was correctly rejected as a report, but the final “100 kg 8 reps RPE 8” passed with all earlier warnings off. Ordinary confirmation still applied. This could leave the next suggestion at 100 kg when a correction to actual RPE 6 would suggest 105 kg.
- When interim speech explicitly pairs an effort label with a target, require a check of the actual effort. Only final words enter the editor. Editing requires rechecking. Clearing the transcript resets the warning. No changes to the target, manual choices, calculation or audio handling.
- Local Node 24 passed all 281 set and consultation dictation tests. Thirteen new cases include RPE and RIR, Hebrew and English, compact and spoken labels, split results, unrelated weight goals and a correction preserving a manual 103.125 kg selection. The browser script passed syntax validation.
- The 390 × 844 Chromium fixture simulates a dropped qualifier, checks that the trainee can correct 8 to 6 by keyboard and verifies no writes before confirmation. In the disposable store, expect one write, target 8, actual 6 and an automatic 105 kg next set. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI by revision.
- This warning requires an explicit target cue beside the effort label in an interim result. It cannot infer missing words in final-only speech or keyboard-only input. Physical iPhone and Android microphones, live speech services, sign-in and calendar flows remain open pending devices, dedicated identities and a matching approved environment. No deployment.

## 2 January 2027 · Keep spoken pain separate from effort

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9b306221cd11b958101092b1dc41b950ef90a1b6) on 07c7d0e8, based on isolated LAB v190 (b21c4716).

- Synthetic HE and EN reproduction on the parent revision. A recognition engine revised “100 kg 8 reps pain 6” to “100 kg 8 reps RPE 6” at the same result index. The first phrase was rejected in isolation, but every recognition warning was false on the final phrase. Confirming those values would yield an automatic 105 kg preview for target 8. A separate pain score of 6 suppresses that suggestion.
- A positive score next to an explicit pain label now blocks voice review. Close the report and use the separate manual set fields. For a recognition mistake, clear the whole transcript or discard the report and start again. Partial edits keep the block. The check carries a flag only and never fills in a pain value, effort or load. No change to calculation or manual weight selection.
- All ten new cases failed before the fix. Node 24 passed all 291 tests in `tests/set-dictation.test.mjs` and `tests/consultation-dictation.test.mjs` after the fix, including split results, zero scores and negation. `node --check scripts/local-dictation-recovery.mjs` passed. The 390 × 844 Chromium fixture simulates a revision and checks that editing, closing and reopening cause zero writes. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI by revision.
- This guard depends on receiving a labelled score in a recognition result. It cannot infer unspoken pain, hidden provider revisions or keyboard dictation history. Real iPhone and Android microphones, live providers, account sign-in and calendar remain unverified without dedicated devices, test identities and a matching approved environment. No deployment.
