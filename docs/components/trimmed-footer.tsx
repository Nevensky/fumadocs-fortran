'use client';
import Link from 'fumadocs-core/link';
import type { FooterProps } from 'fumadocs-ui/layouts/docs/page';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type Item = NonNullable<FooterProps['items']>['next'];

/**
 * fumadocs-ui's footer (Previous and Next, then the page's own foot) for a page of a trimmed route, whose neighbours'
 * payload files trim-export removed: the same cards, with links that load a page when they are clicked rather than
 * prefetch it when they come into view. The page template gives it the items (fumadocs-core's findNeighbour), as
 * fumadocs-ui's own footer finds them.
 */
export function TrimmedFooter({ items, children, className, ...props }: FooterProps) {
  const { previous, next } = items ?? {};
  return (
    <>
      <div
        className={`@container grid gap-4 ${previous && next ? 'grid-cols-2' : 'grid-cols-1'} ${className ?? ''}`}
        {...props}
      >
        {previous && <TrimmedFooterItem item={previous} index={0} />}
        {next && <TrimmedFooterItem item={next} index={1} />}
      </div>
      {children}
    </>
  );
}

function TrimmedFooterItem({ item, index }: { item: NonNullable<Item>; index: 0 | 1 }) {
  const Icon = index === 0 ? ChevronLeft : ChevronRight;
  return (
    <Link
      href={item.url}
      prefetch={false}
      className={`flex flex-col gap-2 rounded-lg border p-4 text-sm transition-colors hover:bg-fd-accent/80 hover:text-fd-accent-foreground @max-lg:col-span-full${index === 1 ? ' text-end' : ''}`}
    >
      <div className={`inline-flex items-center gap-1.5 font-medium${index === 1 ? ' flex-row-reverse' : ''}`}>
        <Icon className="-mx-1 size-4 shrink-0 rtl:rotate-180" />
        <p>{item.name}</p>
      </div>
      <p className="text-fd-muted-foreground">{item.description ?? (index === 0 ? 'Previous Page' : 'Next Page')}</p>
    </Link>
  );
}
