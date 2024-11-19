from pathlib import Path
import sys

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent
alignment_dir = BASE_DIR / "alignment"

# allows the classes inside forced_alignment.py to be ran  
sys.path.append(str(alignment_dir))

#ignoring because IDE doesn't recognize the path appending shenanigans that just happened 
from forced_alignment import ForcedAlignment as fa # type: ignore

#generates time stamps for each word in the first chapter of Moby Dick
results = fa.get_time_stamps("res/forced_alignment/mobydick_001_melville.mp3","res/forced_alignment/mobydick_001_melville.txt")
for result in results:
    print(f" {result[0]}    {result[1]}s - {result[2]}s ")
