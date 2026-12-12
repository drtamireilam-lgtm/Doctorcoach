# Local vision prototype (research only)

This route avoids the external vision API. It starts a reviewed, separately installed llama.cpp multimodal server using local artifacts only and binds to loopback. No model downloads or paid services are performed. A trusted package and an offline/network-isolated local runtime are prerequisites; checking hashes detects unintended file changes, not model quality or package trust.

Example candidate packages: a compatible compact SmolVLM2 or Qwen vision model paired with its architecture-specific GGUF multimodal projector. These are candidates only: the model must support image inputs, strict JSON schema and a 16K context on the selected CPU runtime. No model has been installed or evaluated here; no recommendation of anatomical accuracy is implied.

Use an approved package of the executable, weights, projector, and required runtime libraries. Keep it outside Git. Build a private manifest with schema `dc-local-vision-package-v1`, `modelId` (safe unique alias), and `binary`, `weights`, `projector` objects each containing `file` (basename in package root), `bytes`, and verified `sha256`. The manifest should be prepared from an independently trusted release or approved package, not arbitrary files.

After actual local model installation and verification:
```
python server/surface_local_vision.py PRIVATE_MANIFEST.json LOCAL_PACKAGE_ROOT PRIVATE_SOURCE.mp4 PRIVATE_SCAN_PLAN.json PRIVATE_CANDIDATES.json
```
The output is source-bound v2 research candidates compatible with frame and clip evaluators. Never send private clips or labels to public CI. The synthetic server tests only exercise transport, schema and provenance, not recognition or actual llama.cpp compatibility. Before any LAB release, perform real blinded independent holdout evaluation and rendering checks.

## Isolated direct CLI (3.11 research)

Where loopback service startup is unavailable, use a trusted `llama-mtmd-cli` executable as the manifest's `binary`, with its release libraries and the local weights/projector in the package directory. Establish an OS-isolated network namespace before invocation; the adapter rejects any non-loopback interface or route. The process also receives a clean offline environment and accepts only complete JSON from stdout. A stricter point schema requires `null` coordinates for uncertain/occluded points; the existing runtime validator separately rejects hidden geometry. No private media should be used in CI.

```sh
unshare -Urn python server/surface_local_vision.py PRIVATE_MANIFEST.json LOCAL_PACKAGE_ROOT PRIVATE_SOURCE.mp4 PRIVATE_SCAN_PLAN.json PRIVATE_CANDIDATES.json --isolated-cli
```

`--center-only` is a preliminary research smoke option that evaluates exactly one automatically selected bar-window frame. It cannot satisfy the temporal sequence gate.

### Local research evidence, 2026-12-11

- A public llama.cpp b11567 Linux CPU archive matched its published SHA-256 attestation. Qwen2.5-VL-3B-Instruct Q4_K_M weights and the Q8_0 projector matched the GGUF repository's published SHA-256 and size. Real local model execution was possible; no external inference service or private-media transmission was used.
- In a synthetic blank control the original permissive number-or-null schema allowed numeric coordinates on `uncertain` surfaces; the runtime validator would reject this output. A stricter conditional point schema returned both coordinates null on the repeated blank control. The model still reported a side despite uncertain athlete identity; this is not a verified side or anatomical observation.
- Four private originals were rescanned. Three had an automatic bar window. Exactly one center frame from each of those three windows was processed locally by the real vision model. All three structured outputs indicated uncertain athlete and both surfaces uncertain, with no coordinate pairs; the fourth clip had no automatic window. This is a preliminary coverage/abstention check, not independent anatomical validation or a timing accuracy result.
- The new isolated CLI adapter reproduced a valid uncertainty-only result on one of those exact source frames after the network isolation check passed. Synthetic integration tests exercise fail-closed behavior; they do not prove recognition accuracy. Independent anatomical labels remain absent, and no release is eligible. Do not deploy to LAB or Production on these results.
