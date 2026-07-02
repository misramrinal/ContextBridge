// Document fetcher — routes a URL to the correct integration.
// Each integration gracefully returns null if its API key/credentials aren't configured.
const config = require('../config');
const logger = require('../utils/logger');

function extractUrl(text) {
  const match = text.match(/https?:\/\/[^\s<>|]+/);
  return match ? match[0].replace(/[>|]$/, '') : null;
}

async function fetchGoogleDoc(url) {
  if (!config.GOOGLE_SERVICE_ACCOUNT_KEY_PATH) {
    logger.warn('Google Docs integration not configured');
    return null;
  }
  try {
    const { google } = require('googleapis');
    const docIdMatch = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (!docIdMatch) return null;

    const auth = new google.auth.GoogleAuth({
      keyFile: config.GOOGLE_SERVICE_ACCOUNT_KEY_PATH,
      scopes: ['https://www.googleapis.com/auth/documents.readonly'],
    });
    const docs = google.docs({ version: 'v1', auth });
    const doc = await docs.documents.get({ documentId: docIdMatch[1] });

    let text = '';
    for (const el of doc.data.body.content || []) {
      for (const p of el.paragraph?.elements || []) {
        text += p.textRun?.content || '';
      }
    }
    return text;
  } catch (err) {
    logger.warn({ err: err.message }, 'Google Docs fetch failed');
    return null;
  }
}

async function fetchNotionPage(url) {
  if (!config.NOTION_API_KEY) {
    logger.warn('Notion integration not configured');
    return null;
  }
  try {
    const { Client } = require('@notionhq/client');
    const notion = new Client({ auth: config.NOTION_API_KEY });
    const pageIdMatch = url.match(/([a-f0-9]{32})/i);
    if (!pageIdMatch) return null;

    const blocks = await notion.blocks.children.list({ block_id: pageIdMatch[1] });
    return blocks.results
      .filter(b => ['paragraph', 'heading_1', 'heading_2', 'bulleted_list_item'].includes(b.type))
      .map(b => (b[b.type].rich_text || []).map(rt => rt.plain_text).join(''))
      .join('\n');
  } catch (err) {
    logger.warn({ err: err.message }, 'Notion fetch failed');
    return null;
  }
}

async function fetchConfluencePage(url) {
  if (!config.CONFLUENCE_BASE_URL || !config.CONFLUENCE_API_TOKEN) {
    logger.warn('Confluence integration not configured');
    return null;
  }
  try {
    const axios = require('axios');
    const pageIdMatch = url.match(/pageId=(\d+)/) || url.match(/\/pages\/(\d+)/);
    if (!pageIdMatch) return null;

    const response = await axios.get(
      `${config.CONFLUENCE_BASE_URL}/wiki/rest/api/content/${pageIdMatch[1]}?expand=body.view`,
      { headers: { Authorization: `Basic ${Buffer.from(`${config.CONFLUENCE_USER}:${config.CONFLUENCE_API_TOKEN}`).toString('base64')}` } }
    );
    return response.data.body.view.value.replace(/<[^>]+>/g, ' ');
  } catch (err) {
    logger.warn({ err: err.message }, 'Confluence fetch failed');
    return null;
  }
}

async function fetchDocContent(url) {
  if (url.includes('docs.google.com')) return fetchGoogleDoc(url);
  if (url.includes('notion.so')) return fetchNotionPage(url);
  if (url.includes('atlassian.net')) return fetchConfluencePage(url);
  logger.warn({ url }, 'Unsupported document URL');
  return null;
}

module.exports = { fetchDocContent, extractUrl };
