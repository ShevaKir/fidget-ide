# Speech model of the dictation

Unmodified files of [tinyasr](https://github.com/dkaraush/tinyasr), commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` (2026-12-29). The app ships this folder as is.

| File                   | What it is                                                                                                                                        | License                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `tinyasr-relaxed.wasm` | The recognizer, WebAssembly with relaxed SIMD (`web/`)                                                                                            | Apache 2.0, `LICENSE-tinyasr.txt` |
| `en-ru-uk.tzf.gz`      | The model for English, Russian and Ukrainian (`models/`), trained mainly on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (CC BY 3.0) | Apache 2.0, `LICENSE-tinyasr.txt` |
| `silero_vad.onnx.gz`   | [Silero VAD](https://github.com/snakers4/silero-vad), finds speech in the sound (`models/`)                                                       | MIT, `LICENSE-silero-vad.txt`     |
| `tinylid.bin.gz`       | tinylid, tells the languages apart for the Auto choice (`models/`)                                                                                | Apache 2.0, `LICENSE-tinyasr.txt` |

The model is not in git: `npm install` downloads it with `scripts/speech-model.mjs`, which pins the commit and the checksums.
