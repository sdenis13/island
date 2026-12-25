# The music

The four tracks in `public/music/` are original pieces for a modelled ronroco (five double courses, D4 G4 B4/B3 E4 B4),
rendered offline here. Run in an empty folder with Node, Python (numpy, scipy) and ffmpeg:

    node day-1.mjs && python3 mix-day-1.py                              # 7-high-tremolo.wav -> day-1.mp3
    node day-2-3-night-1.mjs && python3 mix-day-2-3-night-1.py          # 11, 12 -> day-2, day-3; 15 -> night-1

then `ffmpeg -i X.wav -af loudnorm=I=-21:TP=-1.5:LRA=16 -ar 44100 -b:a 128k Y.mp3`. All four sit at -21 LUFS.
