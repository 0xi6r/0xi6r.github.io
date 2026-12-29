import React, { useState, useEffect, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Components } from 'react-markdown';
import { useLocation, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';

interface BlogPost {
  id: string;
  title: string;
  title1: string;
  date: string;
  excerpt: string;
  content: string;
  filename: string;
  category?: string;
  readTime?: string;
  subtitle?: string;
  image?: string;
  youtube?: string;
}

interface FrontmatterMetadata {
  title?: string;
  date?: string;
  excerpt?: string;
  category?: string;
  subtitle?: string;
  readTime?: string;
  image?: string;
  youtube?: string;
  [key: string]: string | undefined;
}

interface ParsedContent {
  metadata: FrontmatterMetadata;
  body: string;
}

const CODE_CSS = `
.article-prose .code-box { position: relative; margin: 1rem 0; background: #000 !important; border: 1px solid #333; border-radius: 8px; }
.article-prose .code-box pre { margin: 0; padding: 1rem; overflow-x: auto; background: #000 !important; }
.article-prose .code-box code { display: block; padding: 0; background: #000 !important; color: #fff !important; text-shadow: none !important; white-space: pre; font-family: monospace; font-size: 0.875rem; line-height: 1.6; }
.article-prose .code-box button { position: absolute; top: 8px; right: 8px; padding: 2px 10px; font-size: 0.75rem; color: #fff; background: #000; border: 1px solid #555; border-radius: 4px; }
.article-prose .inline-code { background: #000 !important; color: #fff !important; padding: 2px 6px; border-radius: 4px; font-family: monospace; }
.article-prose .mermaid-box { margin: 1.5rem 0; overflow-x: auto; text-align: center; }
`;

const CodeBlock: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="code-box">
      <button type="button" onClick={handleCopy}>{copied ? 'Copied' : 'Copy'}</button>
      <pre><code>{text}</code></pre>
    </div>
  );
};

let mermaidPromise: Promise<any> | null = null;

const loadMermaid = (): Promise<any> => {
  if (!mermaidPromise) {
    mermaidPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js';
      script.onload = () => {
        const mermaid = (window as any).mermaid;
        mermaid.initialize({ startOnLoad: false, theme: 'dark', suppressErrorRendering: true });
        resolve(mermaid);
      };
      script.onerror = () => {
        mermaidPromise = null;
        reject(new Error('Mermaid failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return mermaidPromise;
};

const Mermaid: React.FC<{ chart: string }> = ({ chart }) => {
  const [svg, setSvg] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSvg('');
    setFailed(false);

    loadMermaid()
      .then(async (mermaid) => {
        const id = `mermaid-${Math.random().toString(36).slice(2)}`;
        const result = await mermaid.render(id, chart);
        if (!cancelled) setSvg(result.svg);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => { cancelled = true; };
  }, [chart]);

  if (failed) return <CodeBlock text={chart} />;
  return <div className="mermaid-box" dangerouslySetInnerHTML={{ __html: svg }} />;
};

const preloadImage = (src: string): Promise<void> => new Promise((resolve) => {
  const image = new Image();

  image.onload = () => {
    if (typeof image.decode === 'function') {
      image.decode().catch(() => undefined).finally(resolve);
      return;
    }

    resolve();
  };
  image.onerror = () => resolve();
  image.src = src;
});

const getArticleImageSources = (post: BlogPost): string[] => {
  const markdownImages = Array.from(
    post.content.matchAll(/!\[[^\]]*]\(\s*<?([^\s)>]+)>?(?:\s+['"][^)]*['"])?\s*\)/g),
    ([, source]) => source
  );

  return [...new Set([post.image, ...markdownImages].filter((source): source is string => Boolean(source)))];
};

const Blog: React.FC = () => {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [viewCount, setViewCount] = useState<number>(0);
  const [shareCopied, setShareCopied] = useState(false);
  const [preloadedPostId, setPreloadedPostId] = useState<string | null>(null);

  const location = useLocation();
  const navigate = useNavigate();
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const requestedPostId = searchParams.get('post');
  const selectedCategory = searchParams.get('category') || 'All';
  const selectedPost = useMemo(
    () => posts.find((post) => post.id === requestedPostId) || null,
    [posts, requestedPostId]
  );
  const filteredPosts = useMemo(
    () => selectedCategory === 'All'
      ? posts
      : posts.filter((post) => post.category === selectedCategory),
    [posts, selectedCategory]
  );
  const isArticleReady = !selectedPost || preloadedPostId === selectedPost.id;

  const categories = [
    { name: 'All', color: 'bg-gray-700' },
    { name: 'Engineering', color: 'bg-gray-500' },
    { name: 'Red Team', color: 'bg-red-500' },
    { name: 'Vulnerability Research', color: 'bg-orange-500' },
    { name: 'Tool Development', color: 'bg-green-500' },
    { name: 'Threat Intelligence', color: 'bg-purple-500' },
    { name: 'Malware Analysis', color: 'bg-yellow-500' },
    { name: 'Bug Bounty', color: 'bg-emerald-500' },
    { name: 'General', color: 'bg-amber-500' }
  ];

  useEffect(() => {
    loadBlogPosts();
  }, []);

  useEffect(() => {
    if (selectedPost) {
      fetchViewCount(selectedPost.id);
    }
  }, [selectedPost]);

  useEffect(() => {
    let cancelled = false;

    if (!selectedPost) {
      setPreloadedPostId(null);
      return () => {
        cancelled = true;
      };
    }

    setPreloadedPostId(null);
    void Promise.all(getArticleImageSources(selectedPost).map(preloadImage)).then(() => {
      if (!cancelled) {
        setPreloadedPostId(selectedPost.id);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [selectedPost]);

  const fetchViewCount = async (postId: string) => {
    try {
      await fetch(`https://api.countapi.xyz/hit/0xi6r/${postId}`);
      const res = await fetch(`https://api.countapi.xyz/get/0xi6r/${postId}`);
      const data = await res.json();
      setViewCount(data.value || 0);
    } catch {
      setViewCount(0);
    }
  };

  const getRelatedPosts = (currentPost: BlogPost): BlogPost[] => {
    return posts
      .filter(p => p.id !== currentPost.id && p.category === currentPost.category)
      .slice(0, 3);
  };

  const shareUrl = selectedPost
    ? `https://0xi6r.github.io/articles/${encodeURIComponent(selectedPost.id)}/`
    : '';
  const articleSchema = selectedPost ? {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': shareUrl,
    mainEntityOfPage: shareUrl,
    headline: selectedPost.title,
    description: selectedPost.excerpt,
    image: selectedPost.image ? `https://0xi6r.github.io/${selectedPost.image.replace(/^\//, '')}` : 'https://0xi6r.github.io/0xi6r.png',
    datePublished: selectedPost.date,
    dateModified: selectedPost.date,
    articleSection: selectedPost.category,
    keywords: selectedPost.category,
    author: { '@id': 'https://0xi6r.github.io/#isaac' },
    publisher: { '@id': 'https://0xi6r.github.io/#isaac' },
    isPartOf: { '@id': 'https://0xi6r.github.io/#blog' },
    inLanguage: 'en',
  } : null;

  const handleShare = (platform: 'twitter' | 'linkedin') => {
    const text = encodeURIComponent(selectedPost?.title || '');
    const url = encodeURIComponent(shareUrl);

    if (platform === 'twitter') {
      window.open(`https://twitter.com/intent/tweet?text=${text}&url=${url}`, '_blank');
    } else if (platform === 'linkedin') {
      window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${url}`, '_blank');
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  };

  const loadBlogPosts = async (): Promise<void> => {
    try {
      setLoading(true);
      const modules = import.meta.glob('/blogs/*.md', { as: 'raw' });
      const postPromises = Object.entries(modules).map(async ([path, importFn]): Promise<BlogPost> => {
        const content = await importFn() as string;
        const filename = path.split('/').pop()?.replace('.md', '') || '';

        const { metadata, body } = parseFrontmatter(content);

        return {
          id: filename,
          title: metadata.title || filename.replace(/-/g, ' '),
          title1: metadata.title || filename.replace(/-/g, ' '),
          date: metadata.date || new Date().toISOString().split('T')[0],
          excerpt: metadata.excerpt || body.substring(0, 200) + '...',
          content: body,
          filename,
          category: metadata.category || 'General',
          readTime: metadata.readTime || calculateReadingTime(body),
          subtitle: metadata.subtitle || '',
          image: metadata.image || '',
          youtube: metadata.youtube || ''
        };
      });

      const loadedPosts = await Promise.all(postPromises);
      loadedPosts.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setPosts(loadedPosts);
    } catch (err) {
      setError('Failed to load blog posts');
      console.error('Error loading blog posts:', err);
    } finally {
      setLoading(false);
    }
  };

  const parseFrontmatter = (content: string): ParsedContent => {
    const frontmatterRegex = /^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/;
    const match = content.match(frontmatterRegex);

    if (match) {
      const frontmatter = match[1];
      const body = match[2];
      const metadata: FrontmatterMetadata = {};

      frontmatter.split('\n').forEach(line => {
        const [key, ...valueParts] = line.split(':');
        if (key && valueParts.length > 0) {
          metadata[key.trim()] = valueParts.join(':').trim().replace(/^["']|["']$/g, '');
        }
      });

      return { metadata, body };
    }

    return { metadata: {}, body: content };
  };

  const calculateReadingTime = (content: string): string => {
    const wordsPerMinute = 200;
    const words = content.trim().split(/\s+/).length;
    const minutes = Math.ceil(words / wordsPerMinute);
    return `${minutes} min read`;
  };

  const getCategoryCount = (categoryName: string): number => {
    if (categoryName === 'All') return posts.length;
    return posts.filter(post => post.category === categoryName).length;
  };

  const handleCategoryClick = (categoryName: string): void => {
    const params = new URLSearchParams();

    if (categoryName !== 'All') {
      params.set('category', categoryName);
    }

    navigate(`/blog?${params.toString()}`, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePostClick = (post: BlogPost): void => {
    const params = new URLSearchParams();
    params.set('post', post.id);
    if (selectedCategory !== 'All') {
      params.set('category', selectedCategory);
    }

    navigate(`/blog?${params.toString()}`, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToList = (): void => {
    const params = new URLSearchParams();
    if (selectedCategory !== 'All') {
      params.set('category', selectedCategory);
    }

    navigate(`/blog?${params.toString()}`, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const markdownComponents: Components = {
    h1: ({ children }) => (
      <h1 className="text-3xl font-bold mt-8 mb-4 text-gray-100 scroll-mt-20">
        {children}
      </h1>
    ),
    h2: ({ children }) => (
      <h2 className="text-2xl font-bold mt-6 mb-3 text-gray-100 scroll-mt-20">
        {children}
      </h2>
    ),
    h3: ({ children }) => (
      <h3 className="text-xl font-bold mt-4 mb-2 text-gray-100 scroll-mt-20">
        {children}
      </h3>
    ),
    p: ({ children }) => (
      <p className="mb-4 text-gray-300 leading-relaxed">
        {children}
      </p>
    ),
    ul: ({ children }) => (
      <ul className="mb-4 pl-6 space-y-2 list-disc">
        {children}
      </ul>
    ),
    ol: ({ children }) => (
      <ol className="mb-4 pl-6 space-y-2 list-decimal">
        {children}
      </ol>
    ),
    li: ({ children }) => (
      <li className="text-gray-300">
        {children}
      </li>
    ),
    code: ({ children }) => <code className="inline-code">{children}</code>,
    pre: ({ children }) => {
      const child = React.Children.toArray(children)[0] as React.ReactElement<{
        className?: string;
        children?: React.ReactNode;
      }>;
      const language = /language-([\w-]+)/.exec(child?.props?.className || '')?.[1];
      const text = String(child?.props?.children ?? '').replace(/\n$/, '');

      return language === 'mermaid' ? <Mermaid chart={text} /> : <CodeBlock text={text} />;
    },
    blockquote: ({ children }) => (
      <blockquote className="border-l-4 border-amber-500 bg-gray-800 pl-4 py-2 my-4 italic text-gray-300 rounded-r">
        {children}
      </blockquote>
    ),
    strong: ({ children }) => (
      <strong className="font-semibold text-gray-100">
        {children}
      </strong>
    ),
    em: ({ children }) => (
      <em className="italic text-gray-300">
        {children}
      </em>
    ),
    a: ({ children, href }) => (
      <a
        href={href}
        className="text-amber-400 hover:text-amber-300 underline transition-colors duration-200"
        target="_blank"
        rel="noopener noreferrer"
      >
        {children}
      </a>
    ),
    hr: () => (
      <hr className="border-gray-700 my-8" />
    ),
    table: ({ children }) => (
      <div className="overflow-x-auto my-4">
        <table className="min-w-full divide-y divide-gray-700">
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => (
      <thead className="bg-gray-800">
        {children}
      </thead>
    ),
    tbody: ({ children }) => (
      <tbody className="bg-gray-900 divide-y divide-gray-700">
        {children}
      </tbody>
    ),
    tr: ({ children }) => (
      <tr>{children}</tr>
    ),
    th: ({ children }) => (
      <th className="px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-300">
        {children}
      </td>
    ),
  };

  if (loading) {
    return (
      <div className="editorial-home editorial-blog">
        <div className="editorial-shell editorial-blog__shell">
          <div className="editorial-loading">
            <div className="animate-pulse">
              {requestedPostId ? 'Loading article...' : 'Loading blog posts...'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="editorial-home editorial-blog">
        <div className="editorial-shell editorial-blog__shell">
          <div className="editorial-loading">
            {error}
          </div>
        </div>
      </div>
    );
  }

  if (selectedPost && !isArticleReady) {
    return (
      <div className="editorial-home editorial-blog">
        <div className="editorial-shell editorial-blog__shell">
          <div className="editorial-loading">
            <div className="animate-pulse">Preparing article...</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="editorial-home editorial-blog scroll-smooth">
      <style>{CODE_CSS}</style>
      <div className="editorial-shell editorial-blog__shell">
        {selectedPost ? (
          <div className="reader animate-fade-in">
            <Helmet>
              <title>{selectedPost.title} - 0xi6r</title>
              <meta name="description" content={selectedPost.excerpt} />
              <meta property="og:title" content={selectedPost.title} />
              <meta property="og:description" content={selectedPost.excerpt} />
              <meta property="og:type" content="article" />
              <meta property="og:url" content={shareUrl} />
              {selectedPost.image && <meta property="og:image" content={selectedPost.image} />}
              <meta name="twitter:card" content="summary_large_image" />
              <meta name="twitter:title" content={selectedPost.title} />
              <meta name="twitter:description" content={selectedPost.excerpt} />
              {selectedPost.image && <meta name="twitter:image" content={selectedPost.image} />}
              <link rel="canonical" href={shareUrl} />
              {articleSchema && <script type="application/ld+json">{JSON.stringify(articleSchema).replace(/</g, '\\u003c')}</script>}
            </Helmet>

            <button
              className="reader-back"
              onClick={handleBackToList}
              type="button"
            >
              <span>←</span> Research archive
            </button>

            <article>
              <header className="reader-header">
                <p className="article-category">{selectedPost.category}</p>
                <h1 className="reader-title">
                  {selectedPost.title}
                </h1>

                {selectedPost.subtitle && (
                  <p className="reader-subtitle">
                    {selectedPost.subtitle}
                  </p>
                )}

                <div className="reader-header__footer">
                  <div className="article-meta" style={{ marginTop: 0 }}>
                  <time
                    className="flex items-center gap-2"
                    dateTime={selectedPost.date}
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clipRule="evenodd" />
                    </svg>
                    {selectedPost.date}
                  </time>
                  <span>•</span>
                  <span className="flex items-center gap-2">
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" />
                    </svg>
                    {selectedPost.readTime}
                  </span>
                  {viewCount > 0 && (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-2">
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
                          <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
                        </svg>
                        {viewCount} {viewCount === 1 ? 'view' : 'views'}
                      </span>
                    </>
                  )}
                  </div>

                <div className="share-actions" aria-label="Share article">
                  <button
                    onClick={() => handleShare('twitter')}
                    className=""
                    title="Share on Twitter/X"
                  >
                    <svg className="w-4 h-4 text-gray-300" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                    </svg>
                  </button>
                  <button
                    onClick={() => handleShare('linkedin')}
                    className=""
                    title="Share on LinkedIn"
                  >
                    <svg className="w-4 h-4 text-gray-300" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
                    </svg>
                  </button>
                  <button
                    onClick={handleCopyLink}
                    className=""
                    title="Copy link"
                  >
                    {shareCopied ? (
                      <svg className="w-4 h-4 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                      </svg>
                    )}
                  </button>
                </div>
                </div>
              </header>

              <div className="article-prose">
                <ReactMarkdown
                  components={markdownComponents}
                  remarkPlugins={[remarkGfm]}
                >
                  {selectedPost.content}
                </ReactMarkdown>

                {selectedPost.youtube && (
                  <div className="my-8 not-prose">
                    <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-white/10 shadow-2xl">
                      <iframe
                        className="absolute inset-0 w-full h-full"
                        src={`https://www.youtube.com/embed/${selectedPost.youtube}`}
                        title="YouTube video player"
                        frameBorder="0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                    <p className="text-gray-400 text-sm text-center mt-3">
                      <svg className="w-4 h-4 inline-block mr-1 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816-.029-6.185-.484-8.549-4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z"/>
                      </svg>
                      Watch the accompanying video for this article on <a href="https://youtube.com/@0xi6r" target="_blank" rel="noopener noreferrer" className="text-red-400 hover:text-red-300 underline">YouTube @0xi6r</a>
                    </p>
                  </div>
                )}
              </div>

              {getRelatedPosts(selectedPost).length > 0 && (
                <div className="related-section">
                  <h3 className="section-title" style={{ fontSize: '1.45rem', marginBottom: '20px' }}>Related research</h3>
                  <div className="article-grid">
                    {getRelatedPosts(selectedPost).map((related) => (
                      <div
                        key={related.id}
                        className="article-card__body border border-white/10 rounded-2xl cursor-pointer hover:bg-white/5 transition-colors"
                        onClick={() => handlePostClick(related)}
                      >
                        <span className="article-category">
                          {related.category}
                        </span>
                        <h4 className="article-card__title">{related.title}</h4>
                        <span className="text-gray-500 text-xs">{related.readTime}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          </div>
        ) : (
          <div>
            <Helmet>
              <title>Blog - 0xi6r</title>
              <meta name="description" content="Security research, malware analysis, and red team articles" />
              <meta property="og:title" content="Blog - 0xi6r" />
              <meta property="og:description" content="Security research, malware analysis, and red team articles" />
              <meta property="og:type" content="website" />
              <meta property="og:url" content="https://0xi6r.github.io/#/blog" />
              <meta name="twitter:card" content="summary_large_image" />
            </Helmet>

            <header className="archive-heading editorial-archive-heading">
              <h1>Research <br />archive.</h1>
              <p>Technical investigations, defensive lessons, and practical experiments in offensive security.</p>
            </header>

            <div className="archive-filters">
              <div className="flex flex-wrap gap-2 sm:gap-3">
                {categories.map((category) => {
                  const count = getCategoryCount(category.name);
                  if (count === 0 && category.name !== 'All') return null;

                  return (
                    <button
                      key={category.name}
                      onClick={() => handleCategoryClick(category.name)}
                      className={`archive-filter ${selectedCategory === category.name ? 'archive-filter--active' : ''}`}
                      type="button"
                    >
                      <span>{category.name}</span>
                      <span>({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="archive-list">
              {filteredPosts.length === 0 ? (
                <div className="text-center py-12 text-gray-500 italic">
                  <div className="text-6xl mb-4">📝</div>
                  <p>No blog posts found in this category.</p>
                  <button
                    onClick={() => handleCategoryClick('All')}
                    className="mt-4 text-amber-400 hover:text-amber-300 underline"
                  >
                    View all posts
                  </button>
                </div>
              ) : (
                filteredPosts.map((post) => (
                  <article
                    key={post.id}
                    className="archive-item group"
                    onClick={() => handlePostClick(post)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        handlePostClick(post);
                      }
                    }}
                  >
                    <time className="archive-item__date" dateTime={post.date}>
                      {post.date}
                    </time>
                    <div>
                      <h2 className="archive-item__title">{post.title}</h2>
                      <p className="archive-item__copy">{post.subtitle || post.excerpt}</p>
                      <div className="article-meta" style={{ marginTop: '14px' }}>
                      <time
                        className="flex items-center gap-2"
                        dateTime={post.date}
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clipRule="evenodd" />
                        </svg>
                        {post.date}
                      </time>
                      <span className="hidden sm:inline">•</span>
                      <span className="flex items-center gap-2">
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" />
                        </svg>
                        {post.readTime}
                      </span>
                      </div>
                    </div>
                    <span className="archive-item__type">{post.category}</span>
                  </article>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Blog;
