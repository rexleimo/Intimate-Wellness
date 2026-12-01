import { useEffect, useRef, useState } from 'react';
import { publicUrl } from './public-url.ts';
import './pelvic-study.css';
import './liver-study.css';

const MEDIA = publicUrl('/models/liver-surface-contact');
const CHAPTERS = [
  { name: 'Approach', time: 0, note: 'The XL model moves toward the isolated reference surface.' },
  { name: 'First contact', time: 23/24, note: 'The tip stops at the outside of the reference surface.' },
  { name: 'Compression', time: 45/24, note: 'Watch the prop bend and the surface indent locally.' },
  { name: 'Release', time: 56/24, note: 'The prop moves away while the surface returns to rest.' },
];

export function LiverStudy() {
  const video = useRef<HTMLVideoElement>(null);
  const [time,setTime] = useState(0);
  const [ready,setReady] = useState(false);
  const [failed,setFailed] = useState(false);
  const chapter = CHAPTERS.reduce((last, item) => time >= item.time-0.002 ? item : last);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    function syncStatus() {
      if (!player) return;
      setReady(player.readyState >= HTMLMediaElement.HAVE_METADATA);
      setFailed(Boolean(player.error) || player.networkState === HTMLMediaElement.NETWORK_NO_SOURCE);
    }
    const events = ['loadedmetadata','loadeddata','error','suspend'] as const;
    for (const event of events) player.addEventListener(event,syncStatus);
    syncStatus();
    return () => {
      for (const event of events) player.removeEventListener(event,syncStatus);
    };
  },[]);

  function seek(seconds: number) {
    const player = video.current;
    if (!player || !ready) return;
    player.pause();
    player.currentTime = seconds;
    setTime(seconds);
  }

  return <section className="pelvic-study liver-study" aria-labelledby="liver-heading">
    <div className="pelvic-shell">
      <header className="pelvic-header">
        <p className="pelvic-kicker"><span>04</span> Anatomy / Surface response</p>
        <div className="pelvic-heading-row">
          <h1 id="liver-heading">Liver surface study</h1>
          <span className="pelvic-tag">Teaching illustration &middot; Not clinically reviewed</span>
        </div>
        <p>Original Blender XL model and an isolated female HRA liver reference.</p>
      </header>
      <div className="pelvic-grid">
        <div className="pelvic-main">
          <video ref={video} className="liver-study-video" poster={`${MEDIA}.jpg`}
            controls playsInline preload="metadata" aria-label="XL prop approaching and withdrawing from an isolated liver surface"
            onTimeUpdate={event => setTime(event.currentTarget.currentTime)}>
            <source src={`${MEDIA}.webm`} type="video/webm"/>
            <source src={`${MEDIA}.mp4`} type="video/mp4"/>
          </video>
          <section className="pelvic-timeline" aria-label="Surface animation phases">
            {failed && <p className="pelvic-hint" role="status">Video unavailable. The still shows the first contact pose.</p>}
            <div className="pelvic-chapters">
              {CHAPTERS.map(item => <button key={item.name} type="button" disabled={!ready}
                aria-pressed={chapter === item} onClick={() => seek(item.time)}>{item.name}</button>)}
            </div>
          </section>
        </div>
        <aside className="pelvic-inspector" aria-label="Surface contact annotation">
          <div className="pelvic-inspector-section">
            <p className="pelvic-kicker">01 / Current phase</p>
            <h2>{chapter.name}</h2>
            <p>{chapter.note}</p>
          </div>
          <div className="pelvic-inspector-section">
            <p className="pelvic-kicker">02 / Study boundary</p>
            <p>Surface contact only. Bending and indentation are illustrative, not measured force or tissue behavior.</p>
          </div>
        </aside>
      </div>
      <footer className="pelvic-footer">
        <span>Pre-rendered in Blender. No tissue penetration, path or injury prediction.</span>
        <a href="https://humanatlas.io/3d-reference-library" target="_blank" rel="noreferrer">Female HRA &middot; CC BY 4.0</a>
      </footer>
    </div>
  </section>;
}
