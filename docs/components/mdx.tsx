import 'server-only';
import type { ComponentProps } from 'react';
import Link from 'fumadocs-core/link';
import defaultMdxComponents from 'fumadocs-ui/mdx';
import { Accordion, Accordions } from 'fumadocs-ui/components/accordion';
import { Card } from 'fumadocs-ui/components/card';
import { File, Files, Folder } from 'fumadocs-ui/components/files';
import { Step, Steps } from 'fumadocs-ui/components/steps';
import { Tab, Tabs } from 'fumadocs-ui/components/tabs';
import { TypeTable } from 'fumadocs-ui/components/type-table';
import type { MDXComponents } from 'mdx/types';
import { createFortranComponents } from 'fumadocs-fortran/react';
import { Mermaid } from 'fumadocs-fortran/mermaid';
import { siteHref } from '@/lib/shared';
import { isTrimmed } from '@/lib/source';

// fumadocs-fortran's components and its Mermaid, with their links to the site's pages as next/link writes them
// (siteHref): the base path the site is served under (GitHub Pages) and, in the static export, a page's trailing
// slash, without which a hover card's link to an anchor of the page being read reloads the page. Plain <a>s, which
// next/link never sees; Markdown links go through next/link. Server only, as the trailing slash depends on
// DOCS_EXPORT, which the browser's bundle does not have.
const fortranMdxComponents = createFortranComponents({ href: siteHref });

/**
 * The MDX link, fumadocs' Link (next/link for a page of the site), which does not prefetch a page of a trimmed route
 * (DOCS_TRIM_ROUTES, lib/source.ts): trim-export removed the files a prefetch fetches. The page template gives it to
 * createRelativeLink, which resolves a link to a file first.
 */
export function SiteLink(props: ComponentProps<'a'>) {
  return <Link {...props} prefetch={isTrimmed(props.href) ? false : undefined} />;
}

/** fumadocs' Card, whose link does not prefetch a page of a trimmed route either: Card gives its props to Link. */
function SiteCard(props: ComponentProps<typeof Card>) {
  return <Card {...props} {...(isTrimmed(props.href) ? { prefetch: false } : {})} />;
}

/**
 * The MDX components of the docs pages. `narrow: false` draws each Mermaid graph in one layout, without the narrow one
 * for phones: the page template chooses it for generated pages under Large references' settings.
 */
export function getMDXComponents(components?: MDXComponents, { narrow = true }: { narrow?: boolean } = {}) {
  return {
    ...defaultMdxComponents,
    a: SiteLink,
    Card: SiteCard,
    Accordion,
    Accordions,
    File,
    Files,
    Folder,
    Step,
    Steps,
    Tab,
    Tabs,
    TypeTable,
    // ```mermaid blocks, which remarkMdxMermaid (withFortran's graphs) turns into <Mermaid chart="…" />: the API
    // reference's graphs and the pages' own diagrams, drawn by Pele at build time, with a second layout for phones
    // unless `narrow` is false
    Mermaid: (props: { chart: string }) => <Mermaid {...props} href={siteHref} narrow={narrow ? 320 : undefined} />,
    // FortranBadges, FortranBadge, FortranArgs, FortranArg, FortranRef, FortranSource, FortranGraph, FortranIndex,
    // FortranVariants and FortranVariant, which the generated pages use
    ...fortranMdxComponents,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
