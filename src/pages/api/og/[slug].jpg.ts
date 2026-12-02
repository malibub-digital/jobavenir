import type { APIRoute } from 'astro';
import fs from 'fs';
import sharp from 'sharp';
import { getJobBySlug, getIdeaBySlug } from '../../../lib/db';
import { getCategoryImage, getAbsoluteImagePath } from '../../../lib/image-bank';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const rawSlug = params.slug || 'default';
  const slug = rawSlug.replace(/\.jpg$/i, '');

  let imageWebPath = '/images/categories/default.webp';

  if (slug && slug !== 'default') {
    try {
      const job = await getJobBySlug(slug, { includeInactive: true });
      if (job) {
        imageWebPath = getCategoryImage(
          job.data?.category,
          job.data?.metadata?.subCategory || job.data?.domain,
          job.slug
        );
      } else {
        const idea = await getIdeaBySlug(slug, { includeInactive: true });
        if (idea) {
          imageWebPath = getCategoryImage(idea.sector, idea.slug);
        }
      }
    } catch (err) {
      console.warn('[OG API] Lookup error for', slug, err);
    }
  }

  let absPath = getAbsoluteImagePath(imageWebPath);
  if (!fs.existsSync(absPath)) {
    absPath = getAbsoluteImagePath('/images/categories/default.webp');
  }

  try {
    const jpegBuffer = await sharp(absPath)
      .resize(1200, 630, { fit: 'cover', position: 'center' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();

    return new Response(new Uint8Array(jpegBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'Content-Length': String(jpegBuffer.length),
      },
    });
  } catch (err) {
    console.error('[OG API] Sharp render error:', err);
    return new Response('OG image error', { status: 500 });
  }
};

export const HEAD: APIRoute = GET;
