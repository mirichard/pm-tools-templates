import path from 'node:path';
import type { APIRoute } from 'astro';
import { getSearchIndex } from '../../../../../scripts/lib/site-search-index.mjs';

export function getStaticPaths() {
  const { files } = getSearchIndex(path.resolve(process.cwd(), '../..'));
  return [...files].map(([file, body]) => ({ params: { file }, props: { body } }));
}

export const GET: APIRoute = ({ props }) => new Response(props.body, {
  headers: { 'Content-Type': 'application/json; charset=utf-8' }
});
