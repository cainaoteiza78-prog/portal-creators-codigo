// Preload exclusivo do subprocesso de teste: qualquer acesso fora deste dublê falha.
globalThis.fetch=async input => {
  const url=new URL(String(input))
  if (url.origin!=='https://api.tiendanube.com' || !url.pathname.endsWith('/orders')) throw new Error('Rede real proibida neste teste')
  if (url.searchParams.get('page')!=='1') return new Response('',{ status:404 })
  return Response.json([{ id:51245,number:51245,created_at:'2026-08-31T12:00:00+0000',payment_status:'paid',
    subtotal:'180.70',discount:'12.65',shipping_cost_customer:'6.00',total:'174.05',coupon:[{ code:'TEST10' }] }])
}
