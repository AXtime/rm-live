# Load test

`node scripts/load-test.js [--clubs 10] [--viewers 50] [--drivers 80] [--seconds 60]` (L10)

The script starts its own server on a spare port with a throwaway data folder. Then it sets up:
- each club's RM sends an event of `--drivers` drivers whole, then one change a second;
- `--viewers` sockets per club watch that event.

It reports:
- how long RM's requests took;
- how long each change took from RM's request to reaching a viewer;
- whether every viewer got every change;
- CPU and memory.

Senders and viewers run in the same process as the server, so the CPU and memory figures are upper bounds.

## Results

These runs were on December 9, 2026, on an Apple M4 Pro laptop with Node 24.20.

| Clubs × viewers | Sockets | Seconds | RM request p50 / p99 | Change to viewer p50 / p99 | Updates arrived | CPU (one core) | Memory |
|---|---|---|---|---|---|---|---|
| 20 × 100 | 2,000 | 60 | 7.0 / 10.5 ms | 5.6 / 9.6 ms | 120,000 of 120,000 | 15% | 315 MB |
| 50 × 100 | 5,000 | 30 | 5.7 / 12.6 ms | 4.6 / 11.2 ms | 150,000 of 150,000 | 26% | 421 MB |

A busy Saturday might have 10 clubs live at once, with a few dozen people watching each. Fifty clubs with 100 viewers each is well beyond that, and the server still delivered every change in under 35 ms, using a quarter of one core.

A production server would be slower than this laptop: a small cloud machine has perhaps a third of the single-core speed. Even so, the headroom is wide. Memory, at about 80 KB a socket, is the first limit for very large audiences; 1 GB of RAM covers well over 5,000 viewers.

Run the script again on the production machine before going live (see [deploy.md](deploy.md)). Pick figures that match the expected season.
