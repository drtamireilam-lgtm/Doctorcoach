# DoctorCoach Judge — private server prototype (NOT LAB-ready)

This isolated Linux service decodes MP4/MOV/WebM without browser/WebGL,
runs the experimental plate-reversal detector, and optionally calls native
MediaPipe CPU with the existing approved pose model. The model is **not**
bundled, downloaded, or substituted automatically; mount the existing
5,777,746-byte model.task and set DC_POSE_MODEL_PATH. The adapter verifies
its SHA-256 before inference. It reports pose centers, not anatomical surfaces. A unique coarse squat cycle triggers a bounded second 30 Hz pass around each bottom (maximum 3). Fine points must match the same coarse track, be continuous, and agree across pose signals and the bar candidate when present. No anatomical or official ruling is generated. The diagnostic uses yellow/cyan joint-centre overlays only during the freeze and labels them explicitly.

No public endpoint or app integration is enabled. Do not deploy or expose it as
a replacement for the existing Judge. No production credentials or patient
data belong in this service. Run the decoder in an isolated, non-root Linux
runtime without access to production files or outbound network; mount model
read-only. Only the authenticated app gateway should eventually call it.
The local prototype binds to loopback and limits duration, size, concurrency
and processing time. It deletes per-request temporary input/output on completion.

## Development
- Server tests: node --test server/tests/*.test.mjs (requires FFmpeg).
- Container build and native CPU inference passed CI on synthetic no-person frames on the prior revision; real competition inference and the new fine pass still require validation.
- Node 22+, ffmpeg/ffprobe with libx264 and drawtext, Python 3.11/3.12,
  zip, optional native Python requirements (see requirements.txt).
- Run: DC_JUDGE_SERVICE_TOKEN='<32+ character private token>' DC_POSE_MODEL_PATH=/readonly/model.task node server/http.mjs
- Health: GET /healthz. POST /v1/analyze with Bearer token, raw video/mapping
  content-type and Content-Length. JSON is the default response. Optional
  DC_JUDGE_DIAGNOSTIC=1 + Accept: application/zip returns a private zip with
  report and an explicitly provisional motion clip if available.
- Local private audit: node server/validate-local.mjs /private/results /private/*.mp4
- Compare: node server/audit.mjs /private/reference.json /private /private/results
  Nonzero exit means no release. Do not place real clips or manifests in Git.

## Release gate
Require a functioning CPU pose model, unique athlete tracking, sub-frame-level
checkpoint validation against independently reviewed reference windows, separate
surface landmarks with uncertainty, truthful depth/lockout/technical results,
completed annotated export, unambiguous failure/occlusion handling, held-out
clips, and real iPhone acceptance from one upload. The current report always
sets releaseEligible=false; the server lacks a validated anatomical surface
detector and cannot claim equivalent chat analysis. Diagnostic exports are
never official judgments.
