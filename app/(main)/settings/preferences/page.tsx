'use client'

import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export default function PreferencesPage() {
  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Preferences</CardTitle>
          <CardDescription>
            Personal account and reading options
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-foreground-secondary">
            Manage your profile, Kindle delivery address, and alert channels in{' '}
            <Link href="/settings/general" className="text-primary hover:text-primary-hover">
              General settings
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
