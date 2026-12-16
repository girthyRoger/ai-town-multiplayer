import Game, { PHONE_QUERY } from './components/Game.tsx';

import { ToastContainer } from 'react-toastify';
import a16zImg from '../assets/a16z.png';
import convexImg from '../assets/convex.svg';
import { useState } from 'react';
import { useMediaQuery } from 'usehooks-ts';
import MusicButton from './components/buttons/MusicButton.tsx';
import { SERVER_VERSION } from '../convex/contract.ts';

const FOOTER_HEIGHT = 40;

// The spectator page (town-f51): the town fills the window, with the "AI Town" panel floating at
// the top left and a slim footer of credits.
export default function Home() {
  const phone = useMediaQuery(PHONE_QUERY);
  return (
    <main className="fixed inset-0 overflow-hidden font-body bg-brown-900">
      <Game footerHeight={FOOTER_HEIGHT} />
      <div className="town-panel absolute left-3 top-3 sm:left-4 sm:top-4 z-10 px-4 py-1 sm:px-5 sm:py-2 pointer-events-none">
        <h1 className="font-display game-title text-3xl sm:text-5xl leading-none tracking-wide">
          AI Town
        </h1>
      </div>
      {phone ? <PhoneFooter /> : <Footer />}
      <ToastContainer position="bottom-right" autoClose={2000} closeOnClick theme="dark" />
    </main>
  );
}

const ART_LINK = 'https://emanuelledev.itch.io';
const AI_TOWN_LINK = 'https://github.com/a16z-infra/ai-town';
const CONVEX_LINK = 'https://convex.dev/c/ai-town';

function Credits() {
  return (
    <>
      Art:{' '}
      <a className="underline" href={ART_LINK} target="_blank" rel="noreferrer">
        Tiny Farm RPG by Maeve Devs and EmanuelleDev
      </a>
      <span className="mx-2 opacity-60">|</span>
      Built on{' '}
      <a className="underline" href={AI_TOWN_LINK} target="_blank" rel="noreferrer">
        AI Town (a16z)
      </a>
      <span className="mx-2 opacity-60">|</span>
      Powered by{' '}
      <a className="underline" href={CONVEX_LINK} target="_blank" rel="noreferrer">
        Convex
      </a>
    </>
  );
}

function Footer() {
  return (
    <footer
      className="town-footer absolute inset-x-0 bottom-0 z-10 flex items-center gap-4 px-3 text-sm"
      style={{ height: FOOTER_HEIGHT }}
    >
      <MusicButton />
      <div className="flex-grow truncate">
        <Credits />
      </div>
      <span className="opacity-75">v{SERVER_VERSION}</span>
      <a href="https://a16z.com" target="_blank" rel="noreferrer">
        <img className="w-6 h-6" src={a16zImg} alt="a16z" />
      </a>
      <a href={CONVEX_LINK} target="_blank" rel="noreferrer">
        <img className="w-16 h-6" src={convexImg} alt="Convex" />
      </a>
    </footer>
  );
}

// A phone has no room for the credit line: Credits opens it above the footer.
function PhoneFooter() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && (
        <div
          className="town-panel absolute inset-x-3 z-10 p-4 text-sm leading-relaxed"
          style={{ bottom: FOOTER_HEIGHT + 12 }}
        >
          <Credits />
        </div>
      )}
      <footer
        className="town-footer absolute inset-x-0 bottom-0 z-10 flex items-center gap-4 px-3 text-sm"
        style={{ height: FOOTER_HEIGHT }}
      >
        <MusicButton />
        <button className="flex-grow text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          Credits
        </button>
        <span className="opacity-75">v{SERVER_VERSION}</span>
      </footer>
    </>
  );
}
