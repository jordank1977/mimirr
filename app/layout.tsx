import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { SetupChecker } from '@/components/setup-checker'
import './globals.css'

const instrumentSans = localFont({
  src: './fonts/InstrumentSans-Variable-latin.woff2',
  weight: '400 700',
  style: 'normal',
  variable: '--font-sans',
  display: 'swap',
})

const newsreader = localFont({
  src: './fonts/Newsreader-Variable-latin.woff2',
  weight: '200 800',
  style: 'normal',
  variable: '--font-serif',
  display: 'swap',
  adjustFontFallback: 'Times New Roman',
})

const jetbrainsMono = localFont({
  src: './fonts/JetBrainsMono-Variable-latin.woff2',
  weight: '400 800',
  style: 'normal',
  variable: '--font-mono',
  display: 'swap',
  adjustFontFallback: false,
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: '#161513',
}

export const metadata: Metadata = {
  title: 'Mimirr - Book Request Management',
  description: 'Discover and request books for your personal library',
  applicationName: 'Mimirr',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Mimirr',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      className={`dark ${instrumentSans.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
    >
      <body className="font-sans antialiased bg-background text-foreground">
        <SetupChecker />
        {children}
      </body>
    </html>
  )
}
