import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Scholaris — Academic Scholarship Verification & Application Assistant',
  description:
    'Verify scholarship link authenticity and catch upfront-fee fraud before signing in. Manage your academic vault and apply only with explicit signed consent.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="dark"
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html:
          "try{if(localStorage.getItem('scholaris-theme')==='light')document.documentElement.classList.remove('dark')}catch{}"
        }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
