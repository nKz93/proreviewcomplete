import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { sendSMS } from '@/lib/twilio'
import { sendEmail, buildReviewEmailHTML } from '@/lib/resend'
import { generateUniqueCode, interpolateTemplate, normalizePhone } from '@/lib/utils'
import { requireAuth, checkSMSQuota } from '@/lib/auth-guard'
import { checkRateLimit, getIP } from '@/lib/rate-limit'
import { isUUID } from '@/lib/sanitize'
import { APP_URL } from '@/lib/constants'

export async function POST(request: NextRequest) {
  // Rate limit : 5 lancements de campagne par heure par user
  const auth = await requireAuth(request)
  if (auth.error) return auth.error

  const rl = checkRateLimit({ windowMs: 3_600_000, max: 5, identifier: `campaign:${auth.business.id}` })
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Trop de campagnes lancées. Réessayez dans une heure.' }, { status: 429 })
  }

  try {
    const body = await request.json()
    const { campaignId } = body

    if (!isUUID(campaignId)) {
      return NextResponse.json({ error: 'campaignId invalide' }, { status: 400 })
    }

    const supabase = createAdminClient()

    // Vérifier ownership de la campagne
    const { data: campaign } = await supabase
      .from('campaigns')
      .select('*, business:businesses(*)')
      .eq('id', campaignId)
      .eq('business_id', auth.business.id) // ← Ownership check
      .single()

    if (!campaign) {
      return NextResponse.json({ error: 'Campagne introuvable ou non autorisée' }, { status: 404 })
    }

    if (campaign.status === 'sending' || campaign.status === 'completed') {
      return NextResponse.json({ error: 'Cette campagne a déjà été envoyée' }, { status: 409 })
    }

    const business = auth.business
    const { data: customers } = await supabase
      .from('customers')
      .select('*')
      .eq('business_id', business.id)

    if (!customers?.length) {
      return NextResponse.json({ error: 'Aucun client dans ce business' }, { status: 400 })
    }

    // Vérifier quota SMS
    const quotaRemaining = business.monthly_sms_limit - business.monthly_sms_used
    if (campaign.method !== 'email' && quotaRemaining <= 0) {
      return NextResponse.json({ error: 'Quota SMS épuisé' }, { status: 429 })
    }

    await supabase.from('campaigns').update({
      status: 'sending',
      total_recipients: customers.length
    }).eq('id', campaignId)

    let sentCount = 0
    let smsSentCount = 0

    for (const customer of customers) {
      if (campaign.method !== 'email' && smsSentCount >= quotaRemaining) break

      const code = generateUniqueCode()
      const reviewUrl = `${APP_URL}/review/${code}`
      const method = campaign.method === 'both'
        ? (customer.phone ? 'sms' : 'email')
        : campaign.method

      await supabase.from('review_requests').insert({
        business_id: business.id,
        customer_id: customer.id,
        unique_code: code,
        method,
        status: 'pending',
      })

      try {
        if (method === 'sms' && customer.phone) {
          const message = interpolateTemplate(
            business.sms_template as string || '',
            { name: customer.name, business: business.name as string, link: reviewUrl }
          )
          await sendSMS(normalizePhone(customer.phone), message)
          await supabase.rpc('increment_sms_count', { business_id: business.id })
          smsSentCount++
        } else if (method === 'email' && customer.email) {
          const html = buildReviewEmailHTML({
            businessName: business.name as string,
            customerName: customer.name,
            reviewUrl,
          })
          await sendEmail({
            to: customer.email,
            subject: `Votre avis sur ${business.name}`,
            html,
          })
        }

        await supabase.from('review_requests')
          .update({ status: 'sent', sent_at: new Date().toISOString() })
          .eq('unique_code', code)

        sentCount++
      } catch (err) {
        console.error(`Erreur client ${customer.id}:`, err)
        await supabase.from('review_requests')
          .update({ status: 'failed' })
          .eq('unique_code', code)
      }
    }

    await supabase.from('campaigns').update({
      status: 'completed',
      sent_count: sentCount,
      completed_at: new Date().toISOString(),
    }).eq('id', campaignId)

    return NextResponse.json({ success: true, sentCount })
  } catch (error) {
    console.error('Erreur campagne:', error)
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 })
  }
}
