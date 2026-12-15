import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/toaster';

export const metadata: Metadata = {
  title: 'reconPAY',
  description:
    'Réconciliation automatique des transactions de paiement multi-canaux',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Le thème par défaut étant fixé (sombre, sans détection système), la classe
  // est connue dès le rendu serveur : la poser ici évite que next-themes ne
  // l'ajoute après coup, ce qui provoquait un décalage d'hydratation
  // (React #418) sur toutes les pages.
  return (
    <html
      lang="fr"
      className="dark"
      style={{ colorScheme: 'dark' }}
      suppressHydrationWarning
    >
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
        >
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
