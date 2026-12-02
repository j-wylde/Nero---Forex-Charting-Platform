'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, RefreshCw } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { fetchArticle, type ArticleResponse } from '@/lib/feed/api';
import { findSymbol } from '@/lib/market/symbols';
import { NEWS_SOURCES, timeAgo, type NewsItem, type NewsResponse, type NewsSourceState } from '@/lib/news/feed';
import { useMarket } from '@/store/markets';
import { useNewsView } from '@/store/news';
import { useWorkspace } from '@/store/workspace';
import { useClock, useNews } from './useNews';

const KEYS: Record<string, string> = { finnhub: 'FINNHUB_API_KEY', marketaux: 'MARKETAUX_API_TOKEN' };

function Related({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {list.map((ticker) => {
        const known = findSymbol(ticker);
        const chip = 'rounded border border-line px-1 py-px text-[10px] text-mute';
        return known ? (
          <button key={ticker} type="button" data-tip={`Open ${known.name}`}
            className={`${chip} hover:border-accent hover:text-accent`}
            onClick={(e) => { e.stopPropagation(); useWorkspace.getState().setSymbol(known.id); }}>
            {ticker}
          </button>
        ) : <span key={ticker} className={chip}>{ticker}</span>;
      })}
    </span>
  );
}

function stateText(s: NewsSourceState) {
  if (s.state === 'ok') return s.message ? `${s.count} stories (${s.message})` : `${s.count} ${s.count === 1 ? 'story' : 'stories'}`;
  if (s.state === 'not_configured') return `Not set up: add ${KEYS[s.id] ?? 'its key'} on the server`;
  if (s.state === 'skipped') return 'Nothing for this market';
  return s.message ?? 'Unavailable';
}

function Sources({ data }: { data: NewsResponse }) {
  return (
    <details className="border-t border-line px-3 py-2 text-[11px] text-mute">
      <summary className="cursor-pointer select-none">Sources</summary>
      <ul className="mt-1.5 space-y-1">
        {data.sources.map((s) => (
          <li key={s.id} className="flex gap-1.5">
            <span aria-hidden className={`mt-1 size-1.5 shrink-0 rounded-full ${s.state === 'ok' ? 'bg-up' : s.state === 'error' ? 'bg-down' : 'bg-line'}`} />
            <span>
              <a href={NEWS_SOURCES[s.id].url} target="_blank" rel="noopener noreferrer" className="text-ink hover:underline">{s.name}</a>
              {' · '}{stateText(s)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 leading-snug">
        Headlines and summaries come from the sources above. The full article opens on the publisher’s own site.
      </p>
    </details>
  );
}

const WHY: Record<NonNullable<ArticleResponse['unreadable']>, string> = {
  paywall: 'This story is behind a subscription, so it cannot be shown in full here.',
  blocked: 'The publisher does not let this story be read outside its own site.',
  not_article: 'No readable article text could be found on the publisher’s page.',
  unreachable: 'The publisher’s page could not be loaded.',
};

/** The story's full text, read on our server; the provider's summary when the page cannot be read. */
function Body({ article }: { article: NewsItem }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['article', article.url],
    queryFn: ({ signal }) => fetchArticle(article.url, signal),
    staleTime: 30 * 60_000,
    retry: false,
  });
  if (isPending) {
    return (
      <div role="status" aria-label="Loading the article" className="space-y-2">
        {[92, 100, 85, 96, 70].map((w, i) => <div key={i} className="h-3 animate-pulse rounded bg-hover" style={{ width: `${w}%` }} />)}
      </div>
    );
  }
  const blocks = data?.article?.blocks;
  if (blocks?.length) {
    return (
      <div className="space-y-3 text-[13px] leading-relaxed">
        {data?.article?.byline && <p className="text-xs text-mute">{data.article.byline}</p>}
        {blocks.map((b, i) => {
          if (b.type === 'h') return <h4 key={i} className="pt-1 text-sm font-semibold">{b.text}</h4>;
          if (b.type === 'li') return <p key={i} className="flex gap-2"><span aria-hidden className="text-mute">•</span><span>{b.text}</span></p>;
          if (b.type === 'quote') return <blockquote key={i} className="border-l-2 border-line pl-3 text-mute">{b.text}</blockquote>;
          return <p key={i}>{b.text}</p>;
        })}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {article.summary ? (
        <p className="text-[13px] leading-relaxed whitespace-pre-line">{article.summary}</p>
      ) : (
        <p className="text-[13px] text-mute">The source sent no summary for this story.</p>
      )}
      <div role="note" className="rounded border border-line bg-raised p-2.5 text-xs text-mute">
        <p>{isError ? 'The full text could not be loaded just now.' : WHY[data?.unreadable ?? 'not_article']} Above is the summary the news service supplied.</p>
        <div className="mt-2 flex items-center gap-3">
          {(isError || data?.unreadable === 'unreachable') && (
            <button type="button" onClick={() => void refetch()} className="cursor-pointer text-ink underline-offset-2 hover:underline">Try again</button>
          )}
          <a href={article.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ink underline-offset-2 hover:underline">
            Open at {new URL(article.url).hostname}<ExternalLink size={12} aria-hidden />
          </a>
        </div>
      </div>
    </div>
  );
}

function Article({ article, ticker }: { article: NewsItem; ticker: string }) {
  const { close } = useNewsView.getState();
  const zone = useWorkspace((s) => s.chart.settings.timezone);
  const when = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    timeZone: zone === 'local' ? undefined : zone,
  }).format(article.time);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <nav aria-label="Breadcrumb" className="sticky top-0 z-10 flex items-center gap-1 border-b border-line bg-panel px-1.5 py-1 text-xs">
        <button type="button" onClick={close} className="touch-target flex h-7 items-center gap-1 rounded px-1.5 text-mute hover:bg-hover hover:text-ink">
          <ArrowLeft size={14} aria-hidden />News
        </button>
        <span aria-hidden className="text-mute">/</span>
        <span className="truncate text-mute">{ticker}</span>
      </nav>
      <article className="space-y-3 p-3">
        <h3 className="text-[17px] leading-snug font-semibold">{article.headline}</h3>
        <p className="text-xs text-mute">
          <time dateTime={new Date(article.time).toISOString()}>{when}</time> · {article.source}
        </p>
        {article.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={article.image} alt="" referrerPolicy="no-referrer" loading="lazy"
            onError={(e) => { e.currentTarget.hidden = true; }} className="max-h-48 w-full rounded border border-line object-cover" />
        )}
        <Body article={article} />
        <Related list={article.related} />
        <p className="border-t border-line pt-2 text-[11px] text-mute">
          {article.source} via {NEWS_SOURCES[article.provider].name}. Text is shown for reading here and belongs to its publisher.
        </p>
      </article>
    </div>
  );
}

/** Related news for the chart's market, with a reading view for each story. */
export function NewsPanel() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const market = useMarket(symbol);
  const article = useNewsView((s) => s.article);
  const { data, isPending, isError, error, isFetching, refetch, replaying } = useNews(symbol);
  const now = useClock();

  if (replaying) {
    return <p className="p-4 text-xs text-mute">News is hidden during bar replay, so today’s headlines do not reveal what happens next.</p>;
  }
  if (article) return <Article article={article} ticker={market.ticker} />;

  const items = data?.items ?? [];
  const needsKey = data?.sources.filter((s) => s.state === 'not_configured') ?? [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-xs">
        <span className="min-w-0 flex-1 truncate text-mute">
          Stories about <span className="text-ink">{market.ticker}</span>
          {data && <> · updated {timeAgo(data.fetchedAt, now)}</>}
        </span>
        <IconButton label="Refresh news" disabled={isFetching} onClick={() => void refetch()}>
          <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isPending ? (
          <ul aria-label="Loading news" role="status" className="space-y-3 p-3">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="space-y-1.5"><div className="h-2.5 w-24 animate-pulse rounded bg-line" /><div className="h-3.5 w-full animate-pulse rounded bg-line" /><div className="h-3.5 w-2/3 animate-pulse rounded bg-line" /></li>
            ))}
          </ul>
        ) : isError ? (
          <div className="p-4 text-xs">
            <p className="text-mute">{error instanceof Error ? error.message : 'News could not be loaded.'}</p>
            <button type="button" className="btn mt-2 !h-7" onClick={() => void refetch()}>Try again</button>
          </div>
        ) : items.length === 0 ? (
          <div className="space-y-2 p-4 text-xs text-mute">
            <p className="text-ink">No recent stories for {market.ticker}.</p>
            {needsKey.length > 0 && (
              <p>
                This server has no key for {needsKey.map((s) => s.name).join(' or ')}, the services that cover this kind of market.
                Add {needsKey.map((s) => KEYS[s.id]).join(' or ')} to the server settings (see .env.example), then reload.
              </p>
            )}
          </div>
        ) : (
          <ul aria-label={`News about ${market.ticker}`} className="divide-y divide-line">
            {items.map((n) => (
              <li key={n.id}>
                <div role="button" tabIndex={0} data-news={n.id} onClick={() => useNewsView.getState().open(n)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); useNewsView.getState().open(n); } }}
                  className="block w-full cursor-pointer space-y-1 px-3 py-2.5 text-left hover:bg-hover focus-visible:bg-hover">
                  <span className="flex items-center gap-1.5 text-[11px] text-mute">
                    <time dateTime={new Date(n.time).toISOString()} title={new Date(n.time).toLocaleString()}>{timeAgo(n.time, now)}</time>
                    <span aria-hidden>·</span><span className="truncate">{n.source}</span>
                  </span>
                  <span className="line-clamp-3 block text-[13px] leading-snug font-medium">{n.headline}</span>
                  <Related list={n.related} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {data && <Sources data={data} />}
    </div>
  );
}
