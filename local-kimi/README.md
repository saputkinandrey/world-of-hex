# Local Kimi Linear

Standalone Windows experiment; no integration with World of Hex. Uses native
official llama.cpp CUDA binaries and their built-in browser interface.

Current stability work and memory-policy semantics are documented in
[STABILITY.md](STABILITY.md). The December 3 investigations below are historical;
their 768 MiB/page-out automatic-stop policy has been replaced at the user's
request. A memory warning is not a failed inference.

The initial setup did not find a usable chat configuration: real requests were
stopped for critically low RAM despite successful synthetic benchmarks. The
follow-up diagnosis found and corrected the memory-heavy launch profile;
non-stream API, SSE and CLI now complete short requests. See
[DIAGNOSIS.md](DIAGNOSIS.md) for current verification and
[BENCHMARK.md](BENCHMARK.md) for the historical initial measurements.
The original target of retaining 4 GiB free RAM is still not established.
In the December 3 session with all background applications open, the guard also stopped the fixed server
later while idle because of sustained system page output. Short-request success
does not establish unattended stability; the final diagnostic server is stopped.

From PowerShell 7, in this directory:

```powershell
./setup.ps1
./start.ps1
./stop.ps1
./benchmark.ps1
```

Setup downloads only the requested IQ1_M GGUF plus two official runtime archives.
Downloads resume from `.part` files. SHA-256 is checked before installation and on
every subsequent setup. Existing verified components are reused. A hash mismatch
stops setup and preserves the affected file for inspection. No global installs,
Python packages, containers, startup tasks, or automatic model downloads are used.

Backend: `b12948`, commit `18264f8ee545896fbca793f5ddeb48b4e53d5d4b`,
Windows x64 CUDA 12.4. Model revision and SHA-256 are pinned in `config.json`.
Driver 596.49 and RTX 3060 Laptop were detected on this machine.

`start.ps1` opens <http://127.0.0.1:8080> after health checks pass. It uses one
slot, the configured load mode, no mlock, Flash Attention auto, and BelowNormal
process priority. The December 3 short-request profile used `--load-mode none
--no-host`; the stability investigation uses mmap to reduce private commit.
The previous mmap/CPU-MoE failures were launcher interruptions, not proof that
mmap could not infer.
Keep its PowerShell window open for monitoring. Low physical RAM and system page
traffic are warnings, not automatic termination conditions. Critical protection
requires corroborated resource exhaustion and loss of responsiveness, sustained
for 30 seconds; see STABILITY.md for precise conditions and limitations.
`-Diagnostic` writes detailed per-session JSONL telemetry and visible warnings.
`-NoWait` is reserved for caller-monitored tools such as the historical benchmark
and cannot be combined with `-Diagnostic`.
The model's embedded Jinja chat template is used without replacement.
Parameters live in `config.json`; experimental overrides are also available:

```powershell
./start.ps1 -Mode cpu-moe -Threads 8 -MoeCacheMiB 0
./start.ps1 -Mode hybrid -CpuMoeLayers 18 -Threads 8 -MoeCacheMiB 0
./start.ps1 -Mode standard -GpuLayers 12 -Threads 8 -MoeCacheMiB 0
./start.ps1 -Mode cpu-moe -MoeCacheMiB 512
```

Stop the previous server between experiments. `--n-cpu-moe` places experts of the
first N layers on CPU; it does not select N individual experts. This model has
27 blocks. Current defaults keep the first 16 blocks' experts on CPU and the
remaining experts on GPU, with no additional expert cache. Automatic RAM prompt
caching and additional context checkpoints are disabled.
The short-request profile was context 1024, batch 64,
microbatch 8, 4 CPU threads, load mode none and no-host enabled. The current
verified session profile keeps placement/batch/thread settings, uses mmap, and
defaults to context 4096 to fit a multi-turn conversation. The previous
economy attempt (context 2048, batch 64, microbatch 32, CPU MoE + 2048 MiB expert
cache) failed the real chat check. Initial measurements used context 4096,
batch 256 and microbatch 128. The fastest synthetic profile used a 4096 MiB
expert cache; its speed did not carry over to useful real conversations.

OpenAI-compatible endpoint: `POST http://127.0.0.1:8080/v1/chat/completions`.
Use the model ID returned by `/v1/models`. The Think template starts assistant
responses inside `<think>`; a small generation limit may end before the final
answer. Reasoning defaults to the backend's auto detection.
The tested short arithmetic response ended in `reasoning_content` with empty
`content`; expand the reasoning panel in the UI to inspect it. The verified
profile generates about 1.8 tokens/sec and takes about 50 seconds to process
the 101-token cold chat prompt on this machine.

The server runs in its own hidden console. `stop.ps1` verifies process identity,
sends Ctrl+C, and waits for graceful exit. It does not kill unrelated processes.
Historical benchmark cleanup uses `-ForceAfterTimeout` to release memory if graceful exit
does not finish within 30 seconds; an explicit warning records that fallback.
Closing the browser does not stop the server; run the stop script to release RAM
and VRAM from another PowerShell window. There is no start-at-login configuration.

Benchmark details and measured limitations are in [BENCHMARK.md](BENCHMARK.md).
The historical speed benchmark retains conservative abort thresholds and is not
the stability test. Use the following in separate PowerShell windows instead:

```powershell
./start.ps1 -Diagnostic -NoBrowser -Context 4096
# In another window:
./stability.ps1 -IdleMinutes 30
```

`resource-policy.test.ps1` checks policy regressions without loading the model.
The session test records token-budget completion separately from failed streams
and does not interpret language-quality issues as allocation failures.
The monitor prevents automatic idle sleep only during model loading/inference;
the diagnostic session test holds a temporary power request for its full run.
Requests are released when the operation ends and do not edit the power plan.
Use AC power for long tests: Windows Modern Standby can limit these requests on
battery. User-initiated sleep is still respected. Scheduler/suspend gaps are
recorded separately from a compute stall. See STABILITY.md for the observed
Modern Standby interruption and the retained failed-attempt evidence.

Selected experiments can be repeated without rerunning the entire matrix:

```powershell
./benchmark.ps1 -PromptSizes 512 -ThreadCounts 8 -CaseNames E-cache-2048,F-cache-4096
./benchmark.ps1 -PromptSizes 2048,4096,8192 -ThreadCounts 8 -CaseNames D-expert-cache,E-cache-2048,F-cache-4096
```

Benchmark uses the current config's batch, microbatch, RAM cache settings and
minimum context capacity, load mode and host-buffer policy. Restore the values
documented in BENCHMARK.md (including loadMode mmap and noHost false) to
reproduce the initial matrix exactly. No benchmark result is a promise that
arbitrary chat prompts will fit: MoE routing changes which weights are touched.

Runtime files, models, logs, and raw measurements are excluded by `.gitignore`.
