import React, { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, Calendar, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import GitHubShowcase from '../components/GitHubShowcase';

interface BlogPost {
  id: string;
  title: string;
  date: string;
  excerpt: string;
  content: string;
  category?: string;
  readTime?: string;
  subtitle?: string;
  image?: string;
  featured?: boolean;
}

interface FrontmatterMetadata {
  title?: string;
  date?: string;
  excerpt?: string;
  category?: string;
  subtitle?: string;
  readTime?: string;
  image?: string;
  featured?: string;
  [key: string]: string | undefined;
}

const focusAreas = [
  { name: 'Software Engineering', description: 'Designing and building reliable systems that solve real-world problems.' },
  { name: 'Vulnerability Research', description: 'Finding the flaw before it becomes an incident.' },
  { name: 'Red Team', description: 'Testing the assumptions behind a defensive perimeter.' },
  { name: 'Malware Analysis', description: 'Breaking down behavior, persistence, and intent.' },
  { name: 'Tool Development', description: 'Small tools for difficult security problems.' },
  { name: 'Threat Intelligence', description: 'Connecting signals into a clearer picture.' },
  { name: 'Bug Bounty', description: 'Responsible disclosure with useful evidence.' },
];

const parseFrontmatter = (content: string) => {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!match) return { metadata: {} as FrontmatterMetadata, body: content };

  const metadata: FrontmatterMetadata = {};
  match[1].split('\n').forEach((line) => {
    const [key, ...valueParts] = line.split(':');
    if (key && valueParts.length) {
      metadata[key.trim()] = valueParts.join(':').trim().replace(/^["']|["']$/g, '');
    }
  });

  return { metadata, body: match[2] };
};

const formatDate = (date: string) => new Date(date).toLocaleDateString(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

const ArticleImage: React.FC<{ src?: string; alt: string }> = ({ src, alt }) => {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return <div aria-hidden="true" />;
  }

  return <img src={src} alt={alt} onError={() => setHasError(true)} />;
};

const HomePage: React.FC = () => {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadPosts = async () => {
      try {
        const modules = import.meta.glob('/blogs/*.md', { as: 'raw' });
        const loadedPosts = await Promise.all(
          Object.entries(modules).map(async ([path, importFile]): Promise<BlogPost> => {
            const content = await importFile() as string;
            const { metadata, body } = parseFrontmatter(content);
            const id = path.split('/').pop()?.replace('.md', '') || '';
            const words = body.trim().split(/\s+/).length;

            return {
              id,
              title: metadata.title || id.replace(/-/g, ' '),
              date: metadata.date || new Date().toISOString().split('T')[0],
              excerpt: metadata.excerpt || `${body.substring(0, 200)}...`,
              content: body,
              category: metadata.category || 'General',
              readTime: metadata.readTime || `${Math.ceil(words / 200)} min read`,
              subtitle: metadata.subtitle || '',
              image: metadata.image || '',
              featured: metadata.featured === 'true',
            };
          })
        );

        loadedPosts.sort((first, second) => new Date(second.date).getTime() - new Date(first.date).getTime());
        setPosts(loadedPosts);
      } catch (loadError) {
        console.error('Unable to load research posts:', loadError);
        setError('Research could not be loaded right now.');
      } finally {
        setLoading(false);
      }
    };

    void loadPosts();
  }, []);

  const latestPost = posts[0];
  const dispatches = posts.slice(1, 4);
  return (
    <div className="editorial-home">
      <main>
        <section className="editorial-hero">
          <div className="editorial-shell editorial-hero__inner">
            <p className="editorial-eyebrow">0xi6r / software engineer & security researcher</p>
            <div className="editorial-hero__content">
              <h1>Making complex systems easier to understand, build, and secure.</h1>
              <div className="editorial-hero__summary">
                <p>
Investigations and field notes on software engineering, malware, attack surfaces, and the people and infrastructure behind modern threats.</p>
                <Link to="/blog" className="editorial-link editorial-link--light">Explore the archive <ArrowRight size={17} /></Link>
              </div>
            </div>
            <div className="editorial-hero__footer">
              <span>EST. 2021</span>
              <span>Research · analysis · disclosure</span>
            </div>
          </div>
        </section>

        <div className="editorial-shell editorial-content">
          {loading && <p className="editorial-loading">Preparing the latest research…</p>}
          {error && <p className="editorial-loading">{error}</p>}

          {latestPost && (
            <section className="lead-story" aria-labelledby="latest-research">
              <div className="lead-story__heading">
                <p className="editorial-eyebrow editorial-eyebrow--ink">Latest investigation</p>
                <p className="lead-story__index">01 / {String(posts.length).padStart(2, '0')}</p>
              </div>
              <Link to={`/blog?post=${latestPost.id}`} className="lead-story__card">
                <div className="lead-story__image"><ArticleImage src={latestPost.image} alt="" /></div>
                <div className="lead-story__body">
                  <p className="story-type">{latestPost.category}</p>
                  <h2 id="latest-research">{latestPost.title}</h2>
                  <p className="lead-story__excerpt">{latestPost.subtitle || latestPost.excerpt}</p>
                  <div className="story-meta"><span><Calendar size={14} /> {formatDate(latestPost.date)}</span><span><Clock size={14} /> {latestPost.readTime}</span></div>
                  <span className="editorial-link">Read investigation <ArrowUpRight size={17} /></span>
                </div>
              </Link>
            </section>
          )}

          {dispatches.length > 0 && (
            <section className="dispatches" aria-labelledby="recent-dispatches">
              <div className="section-rule-heading">
                <div><h2 id="recent-dispatches">Recent</h2></div>
                <Link to="/blog" className="editorial-link">View all research <ArrowRight size={17} /></Link>
              </div>
              <div className="dispatches__grid">
                {dispatches.map((post, index) => (
                  <Link to={`/blog?post=${post.id}`} className="dispatch" key={post.id}>
                    <div className="dispatch__top"><span>0{index + 2}</span><span>{post.category}</span></div>
                    <div className="dispatch__image"><ArticleImage src={post.image} alt="" /></div>
                    <p className="dispatch__date">{formatDate(post.date)} · {post.readTime}</p>
                    <h3>{post.title}</h3>
                    <span className="dispatch__arrow"><ArrowUpRight size={19} /></span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="focus-areas" aria-labelledby="focus-areas-title">
            <div className="focus-areas__intro">><h2 id="focus-areas-title">A closer look at<br />the focus areas.</h2></div>
            <div className="focus-areas__list">
              {focusAreas.map((area, index) => (
                <Link to={`/blog?category=${encodeURIComponent(area.name)}`} className="focus-area" key={area.name}>
                  <span className="focus-area__number">0{index + 1}</span>
                  <div><h3>{area.name}</h3><p>{area.description}</p></div>
                  <ArrowRight className="focus-area__arrow" size={20} />
                </Link>
              ))}
            </div>
          </section>

          <GitHubShowcase username="0xi6r" maxProjects={3} showLanguage showTopics />
        </div>
      </main>
    </div>
  );
};

export default HomePage;
