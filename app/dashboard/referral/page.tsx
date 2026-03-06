"use client"
import { useState, useEffect } from 'react'
import { Gift, Copy, Check, Users, Star, ArrowRight, Share2, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { createClient } from '@/lib/supabase/client'
import { toast } from '@/components/ui/use-toast'
import { Toaster } from '@/components/ui/toaster'
import { formatDate } from '@/lib/utils'

export default function ReferralPage() {
  const [referralCode, setReferralCode] = useState('')
  const [referrals, setReferrals] = useState<Record<string, unknown>[]>([])
  const [business, setBusiness] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [generating, setGenerating] = useState(false)

  useEffect(() => {
    const fetchData = async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data: biz } = await supabase.from('businesses').select('*').eq('user_id', user.id).single()
      setBusiness(biz)
      if (biz) {
        const { data: refs } = await supabase
          .from('referrals')
          .select('*, referred:businesses!referred_business_id(name)')
          .eq('referrer_business_id', biz.id)
          .order('created_at', { ascending: false })
        setReferrals(refs || [])

        // Récupérer ou créer un code de parrainage
        const existing = refs?.find(r => r.referral_code)
        if (existing) {
          setReferralCode(existing.referral_code as string)
        } else {
          // Générer un code unique
          const code = biz.name.slice(0, 4).toUpperCase().replace(/[^A-Z]/g, 'X').padEnd(4, 'X') + Math.random().toString(36).slice(2, 6).toUpperCase()
          setReferralCode(code)
        }
      }
      setLoading(false)
    }
    fetchData()
  }, [])

  const generateAndSaveCode = async () => {
    if (!business) return
    setGenerating(true)
    try {
      const supabase = createClient()
      await supabase.from('referrals').insert({
        referrer_business_id: business.id,
        referral_code: referralCode,
      })
      toast({ title: 'Code de parrainage créé ✅' })
    } catch {
      toast({ title: 'Code déjà utilisé', description: 'Essayez un autre code', variant: 'destructive' })
    } finally {
      setGenerating(false)
    }
  }

  const referralUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://app.proreview.fr'}/auth/register?ref=${referralCode}`

  const copyLink = () => {
    navigator.clipboard.writeText(referralUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
    toast({ title: 'Lien copié ! 🎉' })
  }

  const shareWhatsApp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(`Essaie ProReview, l'outil pour collecter des avis Google 5⭐ automatiquement ! Inscris-toi avec mon lien : ${referralUrl}`)}`, '_blank')
  }

  const convertedCount = referrals.filter(r => r.status === 'converted' || r.status === 'rewarded').length
  const pendingCount = referrals.filter(r => r.status === 'pending').length

  return (
    <div className="space-y-6 max-w-2xl">
      <Toaster />
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Programme de parrainage</h1>
        <p className="text-gray-500 text-sm">Parrainez des commerçants et gagnez des mois gratuits</p>
      </div>

      {/* Comment ça marche */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { step: '1', emoji: '🔗', title: 'Partagez votre lien', desc: 'Envoyez-le à vos contacts commerçants' },
          { step: '2', emoji: '✅', title: 'Ils s\'inscrivent', desc: 'Avec votre lien et passent en plan payant' },
          { step: '3', emoji: '🎁', title: 'Vous gagnez', desc: '1 mois offert pour vous + 14j d\'essai pour eux' },
        ].map(item => (
          <Card key={item.step} className="text-center shadow-sm">
            <CardContent className="pt-5 pb-4">
              <div className="text-3xl mb-2">{item.emoji}</div>
              <p className="font-semibold text-sm text-gray-900">{item.title}</p>
              <p className="text-xs text-gray-500 mt-1">{item.desc}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Votre lien */}
      <Card className="border-2 border-blue-100 bg-blue-50/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-blue-700">
            <Gift className="w-5 h-5" />
            Votre lien de parrainage
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Input value={referralUrl} readOnly className="bg-white text-sm font-mono" />
            <Button variant="gradient" onClick={copyLink} className="shrink-0">
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            </Button>
          </div>

          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={shareWhatsApp}>
              <Share2 className="w-4 h-4 mr-2" />
              Partager sur WhatsApp
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => {
                window.open(`mailto:?subject=Essaie ProReview !&body=Bonjour, je te recommande ProReview pour collecter des avis Google 5⭐ automatiquement. Inscris-toi avec mon lien : ${referralUrl}`)
              }}
            >
              Envoyer par email
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="bg-white rounded-xl p-3 text-center border border-blue-100">
              <p className="text-xl font-bold text-gray-900">{referrals.length}</p>
              <p className="text-xs text-gray-500">Invités</p>
            </div>
            <div className="bg-white rounded-xl p-3 text-center border border-blue-100">
              <p className="text-xl font-bold text-gray-900">{convertedCount}</p>
              <p className="text-xs text-gray-500">Convertis</p>
            </div>
            <div className="bg-white rounded-xl p-3 text-center border border-blue-100">
              <p className="text-xl font-bold text-green-600">{convertedCount}</p>
              <p className="text-xs text-gray-500">Mois offerts</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Historique parrainages */}
      {referrals.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="w-4 h-4" />
              Vos filleuls
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-gray-100">
              {referrals.map(ref => (
                <div key={ref.id as string} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-gray-900">
                      {(ref.referred as { name: string } | null)?.name || 'En attente d\'inscription'}
                    </p>
                    <p className="text-xs text-gray-400">{formatDate(ref.created_at as string)}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                    ref.status === 'rewarded' ? 'bg-green-100 text-green-700' :
                    ref.status === 'converted' ? 'bg-blue-100 text-blue-700' :
                    'bg-gray-100 text-gray-500'
                  }`}>
                    {ref.status === 'rewarded' ? '🎁 Récompensé' : ref.status === 'converted' ? '✅ Converti' : '⏳ En attente'}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
