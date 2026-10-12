/**
 * Marque reconPAY : deux chevrons qui convergent — un par côté du registre
 * (gauche = transactions internes, droite = règlements partenaires), dans
 * les mêmes couleurs que les badges/graphiques de l'écran de rapprochement.
 * SVG inline (pas d'image externe) pour rester net à toute taille, du
 * favicon au bloc de connexion.
 *
 * Pas de fond dans le SVG : un fond fixe (encre) devenait illisible sur le
 * fond sombre de la sidebar en thème clair. Le conteneur appelant pose le
 * fond (`bg-primary` ou équivalent), qui suit alors le thème comme le reste
 * de l'UI.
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
    </svg>
  );
}
