// Exploratory paired tracker. Require stable high-track neighbours and observed
// agreement with hybrid on BOTH sides. Do not correct a sustained disagreement.
export function guard(H, D) {
  return H.map((h, i) => {
    const d = D[i];
    if (d.c == null || (h.c != null && Math.abs(d.c - h.c - 1200) > 100)) return h;
    let votes = 0;
    for (const dir of [-1, 1]) {
      let side = 0;
      for (let j = 1; j <= 25; j++) {
        const a = H[i + j * dir],
          b = D[i + j * dir];
        if (!b || b.c == null) continue;
        if (Math.abs(b.c - d.c) > 90) break;
        if (a.c != null && Math.abs(a.c - b.c) < 50) side++;
      }
      if (side < 4) return h;
      votes += side;
    }
    return votes >= 24 ? d : h;
  });
}
