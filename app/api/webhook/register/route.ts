import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { requireAuth } from '@/lib/auth-guard'
import { randomBytes } from 'crypto'

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request)
  if (auth.error) return auth.error

  if (auth.business.plan !== 'business') {
    return NextResponse.json({ error: 'Plan Business requis' }, { status: 403 })
  }

  const body = await request.json()
  const { url } = body

  // Valider l'URL
  try {
    const parsed = new URL(url)
    if (!['https:'].includes(parsed.protocol)) {
      return NextResponse.json({ error: 'HTTPS obligatoire pour les webhooks' }, { status: 400 })
    }
  } catch {
    return NextResponse.json({ error: 'URL invalide' }, { status: 400 })
  }

  // Max 5 webhooks par business
  const supabase = createAdminClient()
  const { count } = await supabase
    .from('webhooks')
    .select('*', { count: 'exact', head: true })
    .eq('business_id', auth.business.id)

  if ((count || 0) >= 5) {
    return NextResponse.json({ error: 'Maximum 5 webhooks par compte' }, { status: 409 })
  }

  // Générer un secret HMAC sécurisé
  const secret = 'whsec_' + randomBytes(32).toString('hex')

  const { data: webhook, error } = await supabase.from('webhooks').insert({
    business_id: auth.business.id,
    url,
    secret,
    events: ['review.received', 'feedback.received', 'request.sent'],
  }).select().single()

  if (error) return NextResponse.json({ error: 'Erreur création webhook' }, { status: 500 })

  return NextResponse.json({ webhook }, { status: 201 })
}
