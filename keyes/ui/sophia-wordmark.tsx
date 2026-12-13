// Logo « SophIA » de la page de nouvelle session, dessiné dans la même grille de pixels que l'ancien logo.
// Ajouté par le fork KEYES (keyes/app/sophia-wordmark.tsx), copié par keyes/apply.ts.
// Chaque lettre est une grille de cellules: # = plein, : = ombre du contrepoint, . = vide. Une cellule = 6 unités.
const CELL = 6

const GLYPHS: Record<string, string[]> = {
  S: ["####", "#...", "####", "...#", "...#", "####"],
  o: ["....", "####", "#..#", "#::#", "#::#", "####"],
  p: ["....", "####", "#..#", "#::#", "#::#", "####", "#..."].map((row, index) => (index === 6 ? "#..." : row)),
  h: ["#...", "####", "#..#", "#::#", "#::#", "#::#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", "###"],
  A: [".##.", "#..#", "#..#", "####", "#..#", "#..#"],
}

const WORD = [
  { glyph: "S", color: "var(--icon-base)" },
  { glyph: "o", color: "var(--icon-base)" },
  { glyph: "p", color: "var(--icon-base)" },
  { glyph: "h", color: "var(--icon-base)" },
  { glyph: "I", color: "var(--v2-icon-icon-accent, #FF6300)" },
  { glyph: "A", color: "var(--v2-icon-icon-accent, #FF6300)" },
]

type Cell = { x: number; y: number; weak: boolean; color: string }

const cells: Cell[] = []
let cursor = 0
for (const letter of WORD) {
  const rows = GLYPHS[letter.glyph]
  // Les lettres hautes (S, h, I, A) occupent les rangées 0 à 5; les minuscules à jambage démarrent à la rangée 1.
  const lowercase = rows[0] === "...."
  rows.forEach((row, y) => {
    if (lowercase && y === 0) return
    for (let x = 0; x < row.length; x++) {
      if (row[x] === "#") cells.push({ x: cursor + x, y, weak: false, color: letter.color })
      if (row[x] === ":") cells.push({ x: cursor + x, y, weak: true, color: letter.color })
    }
  })
  cursor += rows[0].length + 1
}

const WIDTH = (cursor - 1) * CELL

export function SophiaWordmark() {
  return (
    <div data-component="sophia-wordmark" class="mx-auto w-3/5" style={{ "aspect-ratio": `${WIDTH} / 42` }}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${WIDTH} 42`}
        fill="none"
        class="wordmark-shimmer block size-full"
        shape-rendering="crispEdges"
      >
        {cells.map((cell) => (
          <rect
            x={cell.x * CELL}
            y={cell.y * CELL}
            width={CELL}
            height={CELL}
            fill={cell.weak ? "var(--icon-weak-base)" : cell.color}
          />
        ))}
      </svg>
    </div>
  )
}
