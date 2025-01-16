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

confidence = fa.gen_VTT_file("res/forced_alignment/mobydick_extract_00.mp3","res/forced_alignment/mobydick_extract-00.txt", "vtt_out/mobydick_extract_00.vtt")

print(f"VTT generated with average confidence of {confidence}")