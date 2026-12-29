import { useCallback, useEffect, useState } from 'react';
import volumeImg from '../../../assets/volume.svg';
import { sound } from '@pixi/sound';
import { useSteadyQuery } from '../../hooks/useSteadyQuery.ts';
import { api } from '../../../convex/_generated/api';

// The footer's music switch (town-f51): small enough for the slim footer, on phones too.
export default function MusicButton() {
  const musicUrl = useSteadyQuery(api.music.getBackgroundMusic);
  const [isPlaying, setPlaying] = useState(false);

  useEffect(() => {
    if (musicUrl) {
      sound.add('background', musicUrl).loop = true;
    }
  }, [musicUrl]);

  const flipSwitch = async () => {
    if (isPlaying) {
      sound.stop('background');
    } else {
      await sound.play('background');
    }
    setPlaying(!isPlaying);
  };

  const handleKeyPress = useCallback(
    (event: { key: string }) => {
      if (event.key === 'm' || event.key === 'M') {
        void flipSwitch();
      }
    },
    [flipSwitch],
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [handleKeyPress]);

  return (
    <button
      onClick={() => void flipSwitch()}
      className="footer-button flex items-center gap-2 px-2 py-1 shrink-0"
      title="Play AI generated music (press m to play/mute)"
    >
      <img className="w-4 h-4" src={volumeImg} alt="" />
      {isPlaying ? 'Mute' : 'Music'}
    </button>
  );
}
