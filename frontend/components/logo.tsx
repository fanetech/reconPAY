/**
 * Marque reconPAY : deux chevrons qui convergent — un par côté du registre
 * (gauche = transactions internes, droite = règlements partenaires), dans
 * les mêmes couleurs que les badges/graphiques de l'écran de rapprochement.
 * SVG inline (pas d'image externe) pour rester net à toute taille, du
 * favicon au bloc de connexion.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="reconPAY"
      className={className}
    >
      <rect x="0" y="0" width="100" height="100" rx="22" fill="#0f1b2d" />
      <path
        d="M 20 30 L 42 50 L 20 70"
        fill="none"
        stroke="#5b9bdb"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 80 30 L 58 50 L 80 70"
        fill="none"
        stroke="#4fb892"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="50" r="5.5" fill="#f6f4ef" />
    </svg>
  );
}
