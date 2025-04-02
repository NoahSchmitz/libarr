from pathlib import Path
import sys
import os
from ebooklib import epub
from epub2txt import epub2txt
from tqdm import tqdm
import torch
#See for more details: https://pytorch.org/audio/stable/generated/torchaudio.pipelines.MMS_FA.html
from torchaudio.pipelines import MMS_FA as bundle # Get pretrained multi-language model

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent
library_dir = BASE_DIR / "library"

# allows the classes inside forced_alignment.py to be ran  
sys.path.append(str(library_dir))

alignment_dir = BASE_DIR / "alignment"
# allows the classes inside forced_alignment.py to be ran  
sys.path.append(str(alignment_dir))
#ignoring because IDE doesn't recognize the path appending shenanigans that just happened 
from forced_alignment import ForcedAlignment# type: ignore

file_path = os.path.join(BASE_DIR, "volume/books/aliceinwonderland.epub")
audio_path = os.path.join(BASE_DIR, "volume/books/aliceinwonderland.m4b")

spine_items = ForcedAlignment.load_spine_html(file_path)

all_cfi_word_pairs = []
for idx, item_id, html_str in spine_items:
    pairs = ForcedAlignment.build_cfi_for_spine_item(html_str, ["pg-footer", "pg-header", "pg-header-heading", "pg-title-no-subtitle", "pg-machine-header"])
    # Instead of .append(), use .extend() to flatten
    all_cfi_word_pairs.extend(pairs)
print(all_cfi_word_pairs)
exit

""" print(f"attempting match alice")
ebook_path = file_path
audiobook_path = audio_path
transcripts_by_chapter = epub2txt(filepath=file_path, clean=True, outputlist=True)

emissions, waveform_size = ForcedAlignment.get_emissions_from_audio(audio_path)
#Get emissions from each channel putting forth the highest confidence from each channel. If someone speaks in the left earm and then someone speaks in the right, we want the confidence from both to be processed and on the same channel.
emissions = torch.max(emissions, dim=0,keepdim=True)[0]
waveform_emission_ratio = waveform_size/emissions.size(1)  #Used to convert emission frame counts to timestamps
span_to_timestamp = lambda span: (waveform_emission_ratio*span)/bundle.sample_rate
text_chunks = ForcedAlignment.remove_transcript_header(transcripts_by_chapter)
print("Preprocessing text")
preprocessed_transcripts = [ForcedAlignment.preprocess_transcript(transcript) for transcript in tqdm(text_chunks)]
audiobook_emissions_by_chapter_and_text_chunks = ForcedAlignment.match_text_chunks_to_emissions(emissions, preprocessed_transcripts,span_to_timestamp)
print("Aligning audiobook and ebook: ", len(audiobook_emissions_by_chapter_and_text_chunks))
results = []
for index in tqdm(range(len(audiobook_emissions_by_chapter_and_text_chunks))):
    try:
        emission, time_offset, text_chunk = audiobook_emissions_by_chapter_and_text_chunks[index]
        transcript = text_chunk.split()
        results.append((ForcedAlignment.align_transcript_and_emissions(transcript,emission,span_to_timestamp),time_offset))
    except Exception as e:
        print("Alignment Exception:",e)
        
processed_results = []
for chapter_index in range(len(results)):
    try:
        scores = [tuple[3] for tuple in results[chapter_index][0]]
        average_score = sum(scores)/len(scores)
        if average_score < ForcedAlignment.confidence_match_threshold:
            continue

        time_offset = results[chapter_index][1]
        for tuple in results[chapter_index][0]:
            word = tuple[0]
            seconds_start = float(tuple[1] + time_offset)
            seconds_end   = float(tuple[2] + time_offset)
            score = tuple[3]
            processed_results.append((word,seconds_start,seconds_end,score))
        time_offset += seconds_start
    except Exception as e:
        print("error iterating over chapter indicies:",e)
try:
    print()#cfi_word_list)
    # This may be the spot to merge: time <-> word <-> CFI
    #time_cfi_word_map = ForcedAlignment.align_cfis_with_audio(all_cfi_word_pairs, processed_results)
    #print(time_cfi_word_map)
except Exception as e:
    print("generation error:",e)
    average_confidence = 0
    vtt_text = "" """
print("Done")
