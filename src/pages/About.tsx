import { ArrowUpRight, Award, Search, Shield } from 'lucide-react';
import { Link } from 'react-router-dom';

const stats = [
  { icon: Shield, value: 'Offensive', label: 'Research & red team' },
  { icon: Award, value: 'OSCP · CEH', label: 'Ongoing Certifications' },
  { icon: Search, value: 'Threat', label: 'Hunting & analysis' },
];

const About = () => (
  <div className="editorial-home editorial-page">
    <main className="editorial-shell editorial-page__main">
      <header className="editorial-page__hero">
        <p className="editorial-eyebrow editorial-eyebrow--ink">About the practice</p>
        <h1>Research for the systems we rely on.</h1>
        <p>Offensive security research focused on finding weaknesses that matter and explaining how to fix them.</p>
      </header>

      <div className="about-layout">
        <section className="about-statement">
          <p className="about-statement__label">01 / Approach</p>
          <h2>Understand the system. Test the assumption. Explain the risk.</h2>
          <div className="about-statement__copy">
            <p>
              I'm Isaac, a security researcher working across vulnerability research, penetration testing, and red team operations. I study how systems work, then look for where they break.
            </p>
            <p>
              I document my investigations, build small tools, and learn in public. The goal is simple: help people make better security decisions before an attacker makes them first.
            </p>
            <p>
              My work covers authentication, data flows, operating systems, malware, and the assumptions that fail under pressure. That makes my testing more targeted and my findings easier to act on.
            </p>
          </div>
          <div className="editorial-actions">
            <a href="/Isaac_CV.pdf" target="_blank" rel="noopener noreferrer" className="editorial-button editorial-button--ink">
              View CV <ArrowUpRight size={16} aria-hidden="true" />
            </a>
            <Link to="/contact" className="editorial-button">Talk to me</Link>
          </div>
        </section>

        <aside className="about-aside">
          <p className="about-statement__label">Research profile</p>
          {stats.map((stat, index) => (
            <div className="about-stat" key={stat.label}>
              <span>0{index + 1}</span>
              <stat.icon size={19} aria-hidden="true" />
              <div><p>{stat.value}</p><small>{stat.label}</small></div>
            </div>
          ))}
        </aside>
      </div>

      <section className="about-closing">
        <p className="editorial-eyebrow editorial-eyebrow--ink">What this site is for</p>
        <p>Useful research, clear methods, and lessons that hold up outside the lab.</p>
      </section>
    </main>
  </div>
);

export default About;
