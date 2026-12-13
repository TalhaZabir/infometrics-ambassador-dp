export function GET() {
  return Response.json({ status: 'ok', runtime: 'vercel' }, { status: 200 });
}
