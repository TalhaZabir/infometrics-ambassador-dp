export async function POST(request) {
  const apiKey = process.env.CLEARBACKDROP_API_KEY;
  if (!apiKey) {
    return Response.json(
      {
        error: 'server_misconfigured',
        message: 'Background removal API key is not configured.',
      },
      { status: 500 }
    );
  }

  let incoming;
  try {
    incoming = await request.formData();
  } catch {
    return Response.json(
      {
        error: 'invalid_form_data',
        message: 'Request must be multipart/form-data.',
      },
      { status: 400 }
    );
  }

  const file = incoming.get('image');
  if (!file || typeof file !== 'object' || typeof file.arrayBuffer !== 'function') {
    return Response.json(
      {
        error: 'no_file',
        message: 'Please upload an image under field "image".',
      },
      { status: 400 }
    );
  }

  if (file.type && !file.type.startsWith('image/')) {
    return Response.json(
      {
        error: 'invalid_file_type',
        message: 'Uploaded file must be an image.',
      },
      { status: 400 }
    );
  }

  try {
    const fd = new FormData();
    fd.append('image', file, file.name || 'photo.jpg');

    const upstream = await fetch('https://clearbackdrop.com/api/v1/remove-background', {
      method: 'POST',
      headers: {
        'X-API-Key': apiKey,
      },
      body: fd,
      signal: AbortSignal.timeout(55000),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      console.error(`ClearBackdrop upstream error: ${upstream.status} ${errText.slice(0, 300)}`);
      const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
      let message = 'Background removal failed upstream.';
      try {
        const parsed = JSON.parse(errText);
        if (parsed?.message) message = parsed.message;
      } catch {
        if (errText) message = errText.slice(0, 200);
      }
      return Response.json({ error: 'upstream_error', message }, { status });
    }

    const buf = await upstream.arrayBuffer();
    const contentType = upstream.headers.get('content-type') || 'image/png';
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('Background removal error:', err);
    return Response.json(
      {
        error: 'upstream_unreachable',
        message: 'Could not reach background removal service.',
      },
      { status: 502 }
    );
  }
}
