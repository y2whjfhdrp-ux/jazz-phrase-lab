# 使用している素材とライブラリ

| 名前 | 用途 | 作者 | ライセンス | 入手元 |
|---|---|---|---|---|
| Salamander Grand Piano V3（`samples/`） | ピアノ音源 | Alexander Holm | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | npm `@audio-samples/piano-mp3-velocity8` 1.0.5（元：archive.org/details/SalamanderGrandPianoV3） |
| Tone.js 15.1.22（`vendor/Tone.js`） | 発音の予約・サンプラー | Yotam Mann ほか | MIT（`vendor/LICENSE-Tone.md`） | npm `tone` 15.1.22 |
| VexFlow 4.2.5（`../poc-02/vendor/`） | 楽譜の表示 | Mohit Muthanna Cheppudira ほか | MIT | POC-02で同梱 |
| fflate 0.8.2（`../poc-04/vendor/`） | .mxlの展開 | 101arrowz | MIT | POC-04で同梱 |

`samples/` の22音（A1〜C7、短3度おき、velocity 8）は、元のMP3を ffmpeg で先頭4秒に切り詰め、最後の1秒をフェードアウトし、モノラル・80 kbpsにしたもの（CC BY 3.0の改変として表示）。
