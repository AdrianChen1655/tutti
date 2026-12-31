"""Reproduce a timing discontinuity from two saved segment measurements."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Observation:
    start: float
    end: float
    rise: float
    padding: int

    def offset_ms(self, take_rise):
        onset = self.rise if take_rise else self.start
        return 1000 * (onset - self.padding / 44100)

    @property
    def duration(self):
        return self.end - self.start


original = Observation(140.11655328798184, 140.42585034013604, 140.08412698412698, 0)
padded = Observation(140.11655328798184, 140.4108843537415, 140.08412698412698, 44)


def shift(rule):
    return padded.offset_ms(rule(padded)) - original.offset_ms(rule(original))


if __name__ == "__main__":
    for row in (original, padded):
        print(
            f"padding: {row.padding:2d} samples   duration: {1000 * row.duration:.1f} ms"
        )
    print(f"300 ms rule: {shift(lambda r: r.duration >= 0.3):+.2f} ms")
    print(f"segment only: {shift(lambda r: False):+.2f} ms")
    print(f"energy only:  {shift(lambda r: True):+.2f} ms")
