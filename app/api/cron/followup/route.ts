import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { sendSMS } from '@/lib/twilio'
import { normalizePhone } from '@/lib/utils'

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  }

  const supabase = createAdminClient()

  const { data: rules } = await supabase
    .from('followup_rules')
    .select('*, business:businesses(id, name, monthly_sms_used, monthly_sms_limit)')
    .eq('is_active', true)

  let sent = 0

  for (const rule of rules || []) {
    const business = rule.business as Record<string, unknown>
    if (!business) continue

    // Respecter le quota SMS
    if ((business.monthly_sms_used as number) >= (business.monthly_sms_limit as number)) continue

    const cutoffTime = new Date(Date.now() - rule.delay_hours * 3_600_000).toISOString()

    // Demandes envoyées non répondues depuis plus de delay_hours, pas encore relancées
    const { data: requestsToFollowup } = await supabase
      .from('review_requests')
      .select('id, unique_code, customer:customers(name, phone)')
      .eq('business_id', business.id as string)
      .eq('status', 'sent')
      .lt('sent_at', cutoffTime)
      .not('id', 'in', `(SELECT request_id FROM followup_sends WHERE followup_number >= ${rule.max_followups})`)

    for (const req of requestsToFollowup || []) {
      const customer = req.customer as Record<string, string | null>
      if (!customer?.phone) continue

      const phone = normalizePhone(customer.phone)
      const reviewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/review/${req.unique_code}`
      const message = (rule.message_template as string)
        .replace('{name}', customer.name || 'client')
        .replace('{business}', business.name as string)
        .replace('{link}', reviewUrl)
        .slice(0, 800)

      try {
        await sendSMS(phone, message)

        await supabase.from('followup_sends').insert({
          request_id: req.id,
          followup_number: 1,
        })

        await supabase.rpc('increment_sms_count', { business_id: business.id })
        sent++
        await new Promise(r => setTimeout(r, 150))
      } catch (err) {
        console.error(`Followup erreur request ${req.id}:`, err)
      }
    }
  }

  return NextResponse.json({ success: true, sent })
}
