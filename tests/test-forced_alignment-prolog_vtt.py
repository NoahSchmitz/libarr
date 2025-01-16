from pathlib import Path
import os
import sys

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent
alignment_dir = BASE_DIR / "alignment"

# allows the classes inside forced_alignment.py to be ran  
sys.path.append(str(alignment_dir))

#ignoring because IDE doesn't recognize the path appending shenanigans that just happened 
from forced_alignment import ForcedAlignment as fa # type: ignore

if not os.path.exists("vtt_out"):
            os.mkdir("vtt_out")

confidence = fa.gen_VTT_file("res/forced_alignment/mobydick_000_melville.mp3","res/forced_alignment/mobydick_prolog.txt", "vtt_out/mobydick_prolog.vtt")

print(f"VTT generated with average confidence of {confidence}")