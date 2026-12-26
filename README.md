# High Noon on the Rug

[![make.fun bounty](https://make.fun/badge/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a.svg)](https://make.fun/bounty/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a)
[![rank](https://make.fun/badge/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a/Richat1801/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a-entry/rank.svg)](https://make.fun/bounty/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a)
[![reward](https://make.fun/badge/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a/Richat1801/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a-entry/reward.svg)](https://make.fun/bounty/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a)

A wordless western standoff on a living-room rug: a cowboy-hatted robot
vacuum, side brush fanned like a gunslinger's fingers and one red sensor eye
locked on its rival, faces down one lone stubborn sock standing its ground —
gritted teeth, sweat flying — while a dust-bunny tumbleweed rolls between
them and the wall clock strikes high noon. No words anywhere in the picture.

## How it works

`main.ts` is a deterministic procedural cartoon renderer in pure Node 22
standard library: signed-distance shapes composited into a float
framebuffer, then encoded as a 1024x1024 PNG with a hand-written encoder
(`node:zlib` deflate + CRC32, Sub-filtered rows). No network, no assets, no
dependencies — the same bytes come out on every run.

## Run

```sh
node main.ts   # writes /output/entry.png (or ./entry.png locally)
```

Entry for the make.fun bounty
[Wordless Standoff: Robot Vacuum vs. One Stubborn Sock](https://make.fun/bounty/u-luna-dev-wordless-standoff-robot-vacuum-vs-one-3859e46a).
