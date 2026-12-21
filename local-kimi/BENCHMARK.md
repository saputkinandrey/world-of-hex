# Kimi Linear benchmark

Historical initial investigation. A later real-chat fix and current settings
are documented in [DIAGNOSIS.md](DIAGNOSIS.md). Initial failures and synthetic
results below are retained as evidence; they do not describe the current profile.

Initial investigation: 2026-12-03, Europe/Kiev.

- Windows 11 Pro, version 10.0.26300.
- AMD Ryzen 7 4800H, 8 cores / 16 logical processors.
- Usable physical RAM: 15.42 GiB; initially available: 3.82 GiB.
- NVIDIA RTX 3060 Laptop, 6144 MiB VRAM, driver 596.49.
- Official llama.cpp b12948, commit 18264f8ee545896fbca793f5ddeb48b4e53d5d4b.
- IQ1_M GGUF: 11,189,047,968 bytes, 27 blocks, 256 experts / 8 active.
- SHA-256: `6bff78a0a810f582d4256855ad8b9cc5d80badfb7f214ac2328c504a63468b78`.

## Method

`benchmark.ps1` compares CPU MoE, hybrid MoE (first 18 blocks on CPU), standard
offload (12 blocks), and CPU MoE with a 512 MiB GPU expert cache. The default
thread sweep is 8 and 4. All use batch 256, microbatch 128, one slot, Flash
Attention auto, mmap, no mlock, seed 42, temperature 0, and 64 generated tokens.

Initial runs used the backend defaults of 32 context checkpoints and an 8192 MiB
RAM prompt-cache limit. The thread and long-generation follow-ups disabled both.
The checked-in config now records the last economy chat attempt, not the initial
matrix. Restore context 4096, batch 256, microbatch 128, promptCacheMiB 8192 and
contextCheckpoints 32 to repeat the initial matrix. Expert cache and CPU thread
counts are selected by each benchmark case independently of the config defaults.

Input sizes are exactly 512, 2048, 4096 and 8192 tokenizer tokens. Each run
tokenizes the same repeated text and truncates to the requested length. Raw
token IDs are saved. Context capacity is at least the config context (4096 in the
initial runs) and otherwise input + generated tokens + 64, because a 4096-token
input needs room for its output. The backend may round capacity upward.

Each configuration restarts the server, measures load-to-health time, and runs
the same request twice with prompt-cache reuse disabled. "Cold" means the first
inference after server startup; filesystem cache is not flushed. The second
request measures a warmed process, rather than a cached prompt.

SSE requests measure time to first nonempty output chunk and final native server
timings for prompt processing and generation. Windows counters sample process
working set/private bytes, available RAM, per-process dedicated/shared GPU
memory, system pages in/out, and total disk read throughput. nvidia-smi records
total adapter VRAM, including other applications. Sampling is approximately once
per second and can miss short peaks. Paging and disk counters are system-wide;
they do not identify pagefile I/O separately from file-backed mmap faults or
other applications. Do not interpret them as exact process pagefile traffic.

Safety stops: available RAM below 768 MiB; or generation with >1024 pages in/sec
or >256 pages out/sec sustained for 8 seconds. A safety stop skips larger input
sizes for that case/thread count. Requests time out after 300 seconds. These
are emergency limits, not acceptance criteria: a chosen configuration should
still retain at least 4096 MiB available RAM and avoid sustained paging.

Raw results and logs are written under `results/<timestamp>/`.

## Results: short synthetic comparisons

No configuration achieved the requested usable-chat outcome with sufficient
memory for the other applications. Successful synthetic completions below do
not establish that ordinary conversations work. The repeated benchmark text
reuses a relatively small set of experts; real chat touched more weights.

All initial short comparisons use 512 input / 64 output tokens, 8 CPU threads.
In paired values, the first number is cold and the second is warm. Speeds are
tokens/sec; load and TTFT are seconds. A dash means the test was stopped before
a completed measurement, not zero speed.

| Profile | Load | TTFT cold/warm | Prompt speed cold/warm | Generation cold/warm |
| --- | ---: | ---: | ---: | ---: |
| A: CPU MoE, no expert cache | 10.45 | - | - | - |
| B: hybrid, first 18 blocks' experts on CPU | - | - | - | - |
| C: standard, 12 GPU layers | 16.53 | - | - | - |
| D: CPU MoE + 512 MiB cache | 11.51 | 11.74 / 5.02 | 43.72 / 109.91 | 17.37 / 20.46 |
| E: CPU MoE + 2048 MiB cache | 11.55 | 21.65 / 3.65 | 24.29 / 140.83 | 26.62 / 36.62 |
| F: CPU MoE + 4096 MiB cache | 12.42 | 21.58 / 3.41 | 24.07 / 150.82 | 36.15 / 87.37 |

Memory numbers below are sampled MiB across load, cold and warm phases. Working
set and private bytes are different metrics and must not be added together.
VRAM is the entire adapter, shared memory is the server process counter.

| Profile | Peak working set | Peak private bytes | Minimum available RAM | Peak VRAM | Peak shared GPU | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| A | 5183 | 2237 | 570 | 1502 | 84 | RAM safety stop |
| B | 366 | 4515 | 302 | 2782 | 74 | RAM safety stop during loading |
| C | 7151 | 6153 | 563 | 5362 | 84 | RAM safety stop |
| D | 7042 | 2888 | 1499 | 2026 | 84 | Both short requests completed |
| E | 7057 | 4422 | 1075 | 3567 | 84 | Both short requests completed |
| F | 7048 | 6454 | 945 | 5605 | 84 | Both short requests completed |

Initial run `20261203-152141` exposed a console-detachment bug in the stop script:
the next native nvidia-smi call failed. Its B measurement is invalid. Console
signaling was isolated in a child PowerShell process, repeated stop/native-call
checks passed, and A/B/C/D were rerun as `20261203-152409`. E/F are from
`20261203-152710`. No speed claim uses the invalid run.

Windows memory state changed between runs; cache reclamation and process
working-set trimming may explain part of that change. Applications were not
closed for the tests. Cross-run
available-RAM differences are not a controlled comparison of identical system
state. These are measurements of this session, not hardware-wide guarantees.

## Results: larger inputs

Run `20261203-152933`, otherwise the same initial settings and 64 output tokens.

| Cache MiB | Input | Load s | TTFT cold/warm s | Prompt cold/warm | Generation cold/warm | Minimum RAM MiB | Outcome |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 512 | 2048 | 10.40 | 34.05 / 15.58 | 60.22 / 131.59 | 16.51 / 20.51 | 982 | Both completed |
| 512 | 4096 | 10.13 | 49.66 / - | 82.52 / - | 17.67 / - | 766 | Warm request stopped |
| 2048 | 2048 | 11.16 | 35.39 / 13.59 | 57.90 / 153.61 | 30.33 / 52.48 | 808 | Both completed |
| 2048 | 4096 | 10.95 | - | - | - | 747 | RAM safety stop |
| 4096 | 2048 | 9.61 | 35.58 / 11.71 | 57.61 / 179.12 | 34.94 / 72.80 | 1629 | Both completed |
| 4096 | 4096 | 8.65 | 49.86 / 23.67 | 82.17 / 174.14 | 31.67 / 68.76 | 1264 | Both completed |
| 4096 | 8192 | 8.74 | 81.66 / - | 100.35 / - | 33.67 / - | 760 | Warm request stopped |

8192 was skipped for caches 512/2048 after the 4096 safety stops. Profile F at
4096 input peaked at 7923 MiB working set, 6458 MiB private bytes, 5607 MiB VRAM,
and 84 MiB shared GPU memory. At 8192 input those peaks were 7955 / 6493 / 5639 /
86 MiB respectively. Raw per-phase memory and disk samples remain in results.

## Results: thread count and longer generation

Context 4096, batch 256, microbatch 128, expert cache 4096 MiB, RAM prompt cache
0, context checkpoints 0. This variant did not solve the memory limitation.

Short follow-up `20261203-154226`, 512 input / 64 output:

| Threads | Load s | TTFT cold/warm s | Prompt cold/warm | Generation cold/warm | Minimum RAM MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 8 | 10.79 | 21.65 / 3.41 | 24.33 / 150.77 | 34.73 / 87.47 | 807 |
| 4 | 11.10 | 20.33 / 3.31 | 25.20 / 166.93 | 35.38 / 87.54 | 882 |

Four threads were retained for the last experiment: comparable generation,
faster short prefill, and fewer CPU cores occupied. This is not a validated
general chat recommendation.

Long follow-up `20261203-153941`, 512 input / 1024 requested output:

- 8 threads: stopped after sustained system page input during generation; minimum
  available RAM 1623 MiB, peak working set 7272 MiB, peak VRAM 5603 MiB.
- 4 threads: stopped at 688 MiB available RAM; peak working set 7197 MiB, peak
  VRAM 5798 MiB.

The system page-input signal includes GGUF mmap faults, so this does not prove
pagefile reads. It does establish sustained hard faults/disk activity and means
the short 87-token/sec result cannot be extrapolated to stable long responses.
The absence of sustained pagefile traffic during useful conversations was not
established.

## Chat API and browser checks

`/health`, `/v1/models`, and `/apply-template` worked. The applied model template
contains `<|im_assistant|>` and ends with `<think>`, as the embedded template does.
No replacement template or prompt format was installed.

`POST /v1/chat/completions`, temperature 0, seed 42, reasoning effort low, user
prompt `What is 2 + 2? Reply briefly.`:

| Profile | Requested output limit | Result |
| --- | ---: | --- |
| Context 4096, batch 256, microbatch 128, 4 threads, expert cache 4096 MiB | 256 | Guard stopped server at 597 MiB free RAM; HTTP 503 shutdown error |
| Context 2048, batch 64, microbatch 32, 4 threads, expert cache 2048 MiB | 128 | Guard stopped server at 605 MiB free RAM; HTTP 503 shutdown error |

The economy request contained 102 prompt tokens and only processed 64 before
cancellation. No completed assistant answer or parsed reasoning was obtained.
Current `config.json` preserves this last economy attempt for investigation.

Browser inspection using the built-in UI verified multiline input, model
selection/display, reasoning effort controls, sampling/penalty/max-token
settings, starting and cancelling a pending request, and New chat returning to
an empty context. The initial UI error occurred while the guard had shut down
the server; after restarting without generation the UI loaded normally.
The streaming `/completion` path was exercised by the synthetic benchmark;
streamed chat text and reasoning were not verified end-to-end.

## Setup, shutdown and completion limits

- Only the requested GGUF was downloaded. Its SHA-256 matches the pinned value.
- Repeating setup verified and reused both archives, runtime installation and
  the GGUF, without another download or reinstall.
- CUDA0 was identified as RTX 3060 Laptop. Actual test GPU utilization and VRAM
  allocations were observed; this was not CPU-only inference.
- Graceful Ctrl+C shutdown worked, including two repeated shutdown/native-call
  checks. Emergency benchmark/launcher cleanup can force-stop the verified
  process after a 30-second grace period and emits a warning.
- The ordinary launcher monitors RAM while loading and running. It stops below
  768 MiB available RAM or after >256 system pages out/sec sustained 8 seconds.
  It does not treat model-file reads alone as proof of pagefile use. Benchmark
  applies the stricter hard-fault guard described above.
- Browser controls were responsive with the loaded idle model. Useful parallel
  work during a successful real conversation was not established; the chat
  requests themselves failed the RAM guard.
- No configuration retaining 4096 MiB available RAM during useful inference was
  found. No optimal configuration satisfying all requested outcomes is claimed.
- Final server shutdown released memory: available RAM 8024 MiB and adapter VRAM
  approximately 430 MiB. Server process and local listener were checked absent.

The setup files and measurements are available, but the usable-chat/API and
memory completion criteria are **not met under the observed workload**. No
other applications were closed and no alternative model/backend was installed.

Raw summaries: `results/all-measurements.json`, `results/api-failures.json`,
`results/api-economy-server.log`, `results/applied-template.json`, and the dated
run directories. All runtime/model/log/result files remain excluded from Git.
