import torch
import torchaudio
import os
from typing import List
from ffmpeg import FFmpeg
from pathlib import Path
import uroman
from tqdm import tqdm
from epub2txt import epub2txt
from nltk import edit_distance
import nltk
nltk.download("stopwords")
from nltk.corpus import stopwords

# https://pytorch.org/audio/stable/generated/torchaudio.pipelines.MMS_FA.html
from torchaudio.pipelines import MMS_FA as bundle # Get pretrained multi-language model

#TODO: Use os.path.splitext(book_file)
#TODO: Check channel data for emissions (what if different left and right channel?)
'''
ForceAlignment - stores functions used to align text to audio
'''
class ForcedAlignment:
    # Reference Material November 11, 2024 - https://pytorch.org/audio/main/tutorials/forced_alignment_tutorial.html
    #                                      - https://pytorch.org/audio/stable/tutorials/forced_alignment_for_multilingual_data_tutorial.html
    #                    January  20, 2025 - https://pytorch.org/audio/stable/tutorials/speech_recognition_pipeline_tutorial.html

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu" ) # use GPU if available
    model = bundle.get_model(with_star=False).to(device)             # use Pretrained model. Don't return features
    tokenizer = bundle.get_tokenizer()
    aligner   = bundle.get_aligner()
    labels    = bundle.get_labels(star=None)
    stopwords = set(stopwords.words("english"))
    
    '''
    get_emmissions_from_audio - takes in an file path for audio, processes the audio with an ML model
        and turns it to a result the aligner can process and caches the results. It also returns the waveform size
    Args:
        audio_file_path - string containing the filepath to the audiofile
        use_cache - if true, reads and writes to ".emissions" file in preprocessing directory 
    Returns:
        returns tuple of emissions from the model that the aligner can use along with the audiowaveform and a waveform size
        i.e. emissions, waveform_size
    '''
    def get_emmissions_from_audio(audio_file_path, use_cache = True):
        if use_cache:
            preprocessing_audio_file_path_prefix = ForcedAlignment.get_preprocessing_audio_file_path_prefix(audio_file_path)
            emissions_save_file = preprocessing_audio_file_path_prefix + "emissions.cache"
            waveform_size_save_file = preprocessing_audio_file_path_prefix + "waveformsize.cache"
            if os.path.exists(emissions_save_file) and not os.path.exists(waveform_size_save_file):
                waveform, sample_rate = torchaudio.load(audio_file_path) # has ffmpeg and Sox system calls built-in
                waveform = waveform.to(ForcedAlignment.device)
                if sample_rate != bundle.sample_rate:
                    waveform = torchaudio.functional.resample(waveform,sample_rate,bundle.sample_rate)
        
                torch.save(waveform.size(1),waveform_size_save_file)

            if os.path.exists(emissions_save_file):
                return torch.load(emissions_save_file,weights_only=False).to(ForcedAlignment.device), torch.load(waveform_size_save_file,weights_only=False)
        
        #used for chunking. Constants given should be roughly 2 minutes of audio at a time with a 20 second context overlap.  
        context_size = 480128 # 2 minutes?
        context_overlap = 80021 # 20 seconds?
        assert(context_overlap<context_size)
        
        waveform, sample_rate = torchaudio.load(audio_file_path)  # has ffmpeg and Sox system calls built-in
        waveform = waveform.to(ForcedAlignment.device)
        if sample_rate != bundle.sample_rate:
            waveform = torchaudio.functional.resample(waveform,sample_rate,bundle.sample_rate)
        
        with torch.inference_mode(): # Use model with promise of not training it (for performance reasons)
            emissions = []
            first_pass = True
            for waveform_index in tqdm(range(0,waveform.size(1),int(context_size))):
                start_of_waveform = int(waveform_index - ( context_overlap if not first_pass else 0))
                end_of_waveform = int(waveform_index + context_size + context_overlap)
                waveform_to_process = waveform[:, start_of_waveform : end_of_waveform]
                emissions_to_process , _ = ForcedAlignment.model(waveform_to_process)
                waveform_to_emmisison_coefficent = emissions_to_process.size(1)/waveform_to_process.size(1)
                emission_start = (int(waveform_to_emmisison_coefficent*context_overlap) if not first_pass else 0)
                emission_end = emission_start + int(waveform_to_emmisison_coefficent*context_size)
                trimmed_emissions = emissions_to_process[:,emission_start:emission_end]
                emissions.append(trimmed_emissions)
                if first_pass:
                    first_pass = False
            
            emissions  = torch.cat(emissions,dim=1)
            
            if use_cache:
                torch.save(emissions,emissions_save_file)
                torch.save(waveform.size(1),waveform_size_save_file)
            return emissions, waveform.size(1)

    '''remove_transcript_header - takes in an ebook split into chapters and removes repeated text from
        the beginning of each chapter and removes chapters that are extremely small
    Args:
        collection_of_chapters - A list of strings, each containing a chapter of an ebook
    Returns:
        returns A list of strings, each continaing a cleaned chapter of the ebook'''
    def remove_transcript_header(collection_of_chapters: List[str]) -> List[str]:
        how_many_words_to_check = 20
        word_counter = {}
        for chapter in collection_of_chapters:
            word_tracker = {}
            section_of_interest = chapter.split()[:how_many_words_to_check]
            for word in section_of_interest:
                if word.lower() in ForcedAlignment.stopwords:
                    continue
                if word not in word_tracker:
                    if word in word_counter:
                        word_counter[word]+=1
                    else:
                        word_counter[word]=1
                    word_tracker[word] = 1
        
        #Remove all words before some word that occurs this many times across per chapter 
        delete_preceding_text_if_exceeds = 2*len(collection_of_chapters)//3
        cleaned_chapters = []
        for chapter in collection_of_chapters:
            split_chapter = chapter.split()[:how_many_words_to_check]
            delete_before_index = 0
            if len(split_chapter) != how_many_words_to_check: # don't add chapters to list that are less than How many words we're checking (e.g. [MAP], [COVER])
                continue
            for word_index in range(len(split_chapter)):
                word = split_chapter[word_index]
                if word.lower() in ForcedAlignment.stopwords:
                    continue
                elif delete_preceding_text_if_exceeds < word_counter[split_chapter[word_index]]:                    
                    delete_before_index = word_index
            
            cleaned_chapters.append(" ".join(chapter.split()[delete_before_index+1:]))
        return cleaned_chapters

    '''
    preprocess_transcript - takes in arbitrary string and returns the 
        list of strings that the forced alignemnt model can recognize (latin alphabet).
        removed text that is known to not be part of the audiobook. 
    Args:
        transcript - string to be processed
    Returns:
        List of Pre-processed words present in transcript
    '''
    def preprocess_transcript(transcript: str) -> List[str]:
        uroman_text_processor = uroman.Uroman()
        transcript = uroman_text_processor.romanize_string(transcript)
        transcript = transcript.lower()
        #replace right single quotation mark with apostrophe
        transcript = transcript.replace("’","'")
        #replace left single quotation mark with apostrophe
        transcript = transcript.replace("‘","'")
        #replace right double quotation mark with two apostrophes
        transcript = transcript.replace("”","''")
        #replace left double quotation mark with two apostrophes
        transcript = transcript.replace("“","''")
        #TODO: replace accepted chars with bundle labels.
        accepted_chars =  {'a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q','r','s','t','u','v','w','x','y','z',"'"}
        preprocessed_transcript = []
        for char in transcript:
            if char in accepted_chars:
                preprocessed_transcript+=[char]
            else:
                preprocessed_transcript+=[" "]
        
        return "".join(preprocessed_transcript).strip().split()
    
    #TODO: Increase comments quantity to explain what/why is going on here 
    #TODO: Remove repeating tokens from emissions during comparison
    #TODO: Find a smaller context size and context start that works just as well for a siginficant speedup during alignment process 
    #ASSUME NO TRANSCRIPT OFFSET
    def remove_audio_header(emissions, transcript):
        greedy_token_indicies = torch.flatten(torch.argmax(emissions,dim=-1))
        #assume emission None token is mapped to 0
        indicies_of_clean_tokens_indicies = torch.where(greedy_token_indicies)[0]
        cleaned_tokens_indicies = greedy_token_indicies[indicies_of_clean_tokens_indicies]
        labeled_tokens = [ForcedAlignment.labels[index] for index in cleaned_tokens_indicies]
        characters_from_audio = "".join(labeled_tokens)
        characters_from_transcript = "".join(transcript)
        character_index_to_word_index = []
        character_count = 0
        for word_index, word in enumerate(transcript):
            for character in word:
                character_index_to_word_index.append(word_index)

        indicies_of_non_spaces_from_transcript = [index for index in range(len(characters_from_transcript)) if characters_from_transcript[index] != "'"]
        spaceless_transcript = "".join( [characters_from_transcript[index] for index in indicies_of_non_spaces_from_transcript])

        # how far to the left and right as an offset between formats to compare. mediums ought to align within 1000 characters
        format_offset_search_range = 1000
        edit_distance_search_values = torch.zeros(format_offset_search_range)

        #offset_to_format_index = lambda offset : offset + format_offset_search_range
        #format_index_to_offset = lambda fi : fi - format_offset_search_range


        #Where to start the comparison search
        context_window_start = 0
        #how many characters should be in the window context of both mediums
        context_window_size = 100

        for format_index in range(edit_distance_search_values.size(-1)):
            try:
                edit_distance_search_values[format_index] = edit_distance(characters_from_audio[context_window_start+format_index:context_window_start+context_window_size+format_index],spaceless_transcript[context_window_start:context_window_start+context_window_size])
            except IndexError:
                continue
            except Exception as e:
                print(e)
                raise e
        desired_offset_index = torch.argmin(edit_distance_search_values)
        desired_offset = desired_offset_index
        
        emissions_start_index = indicies_of_clean_tokens_indicies[desired_offset]
        return (emissions[:,emissions_start_index:],transcript,-emissions_start_index)

    preprocessed_folder_path = str(Path(__file__).resolve().parent) + "/preprocessing"
    
    '''
    get_preprocessing_audio_file_path_prefix - Creates the preprocessing directory if it doesn't exist.
        It then returns a prefix to be used based on the audio file path
    Args:
        audio_file_path - path to audio file that will be processed
    Returns:
        String contining a file path and name prefix to be used for preprocessing
    '''
    def get_preprocessing_audio_file_path_prefix(audio_file_path):
        audio_path_as_list = audio_file_path.split(".")
        audio_name = audio_path_as_list[-2].split("/")[-1]
        if not os.path.exists(ForcedAlignment.preprocessed_folder_path):
            os.mkdir(ForcedAlignment.preprocessed_folder_path)
        return ForcedAlignment.preprocessed_folder_path + "/" + audio_name + "_preprocessed_"

    '''
    remove_preprocessed_audio_file_path - Safely deletes a file and removes preprocessing directory
        if nothing is inside of it  
    Args:
        preprocessed_audio_file_path - file to be deleted
    '''
    def remove_preprocessed_audio_file_path(preprocessed_audio_file_path):
            if os.path.exists(preprocessed_audio_file_path):
                os.remove(preprocessed_audio_file_path)
            if len(os.listdir(ForcedAlignment.preprocessed_folder_path)) == 0:
                os.rmdir(ForcedAlignment.preprocessed_folder_path)

    '''
    split_audiobook_to_chapters - splits an audiofile containing M4b into one ".wav" per chapter and
        returns a List containing a tuple of the path to the new wav files and the start time in the original file the chapter was 
        containing the start time of each chapter
    Args:
        audio_file_path - path to audio to be processed
    Returns:
        List of tuple of file path for the new .wav file location and the start time of each chapter in the original audiobook
    '''
    def split_audiobook_to_chapters(audio_file_path:str) -> List[tuple]:
        
        preprocessed_audio_file_path_prefix = ForcedAlignment.get_preprocessing_audio_file_path_prefix(audio_file_path)

        #get metadata
        ffmetadata_file = preprocessed_audio_file_path_prefix + "ffmetadata.txt"
        FFmpeg().option("y").input(audio_file_path).output(ffmetadata_file , {"f":"ffmetadata"} ).execute()
        
        #go through metadata to get chapter time stamps
        chapters = []
        with open(ffmetadata_file, "r") as metadata_file_object:
            in_chapter=False
            metadata_lines = metadata_file_object.readlines()
            for metadata_line in metadata_lines:
                if metadata_line.strip() == "[CHAPTER]":
                    in_chapter=True
                if not in_chapter:
                    continue
                if metadata_line.startswith("TIMEBASE"):
                    time_base_array = metadata_line.split("=")[-1].strip().split("/")
                    time_base = float(int(time_base_array[0])/int(time_base_array[1]))
                elif metadata_line.startswith("START"):
                    start_time = int(time_base*float(metadata_line.split("=")[-1]))
                elif metadata_line.startswith("END"):
                    end_time = int(time_base*float(metadata_line.split("=")[-1]))
                    chapters.append((start_time,end_time))
                    in_chapter = False
                
                metadata_line = metadata_file_object.readline()
        

        chapters = sorted(chapters,key= lambda x:x[0])
        output = []
        chapter_counter = 1
        for chapter in chapters:
            output_path = f"{preprocessed_audio_file_path_prefix}chapter{chapter_counter}.wav"
            chapter_counter+=1
            start_time = chapter[0]
            end_time = chapter[1]
            FFmpeg().option("y").input(audio_file_path,ss=ForcedAlignment.format_time(start_time),to=ForcedAlignment.format_time(end_time)).output(output_path, map_metadata = -1, reset_timestamps=1, ar = bundle.sample_rate).execute()
            output.append((output_path,start_time))
        
        ForcedAlignment.remove_preprocessed_audio_file_path(ffmetadata_file)
        return output

    '''
    gen_VTT_by_chapter - creates a VTT file given an m4b audio file and an epub
    Args:
        in_audio_file_path - the path to the audio
        in_transcript_file_path - the path to the transcript
        out_vtt_file_path (optional) - the path to write the VTT file to. Defaults to 'local directory/output.vtt'
        out_confidence_append_file_path (optional) - the path to write a confidence record to. Defaults to no behavior
    Returns:
        float representing average confidence across all words in transcript
    '''
    def gen_VTT_by_chapter(audio_file_path : str, transcript_file_path : str, out_vtt_file_path = "output.vtt", out_confidence_append_file_path = None):
        transcripts_by_chapter :List[str] = epub2txt(filepath= transcript_file_path,clean=True,outputlist=True)
        chapters = ForcedAlignment.split_audiobook_to_chapters(audio_file_path)
        
        transcripts_by_chapter = ForcedAlignment.remove_transcript_header(transcripts_by_chapter)
        if len(transcripts_by_chapter) == 1 and len(chapters) != 1:
            print ("Epub lacks chapter encodings")
            for chapter in chapters:
                ForcedAlignment.remove_preprocessed_audio_file_path(chapter[0])
            return 0

        #which chapter to start the confidence evaluation on
        search_center_offset = 2
        #how many chapters should be tested (following + current)
        sequential_chapter_search_range = 1
        # how far to the left and right of those chapters to check for an offset between formats, range 1 works since ebooks have tables of contents and audio books don't.
        chapter_offset_search_range = 2

        confidence_search_values = torch.zeros((sequential_chapter_search_range,chapter_offset_search_range*2+1))
        offset_to_confidence_index = lambda offset : offset + chapter_offset_search_range
        confidence_index_to_offset = lambda ci : ci - chapter_offset_search_range 
        
        print("looking for highest confidence score for chapter offset")
        offset_results = 0
        for chapter_search_index in range(sequential_chapter_search_range):
            print(f"Getting alignment score from chapter {chapter_search_index+1} out of {sequential_chapter_search_range}")
            for confidence_index in tqdm(range(confidence_search_values.size(-1))):
                try:
                    offset = confidence_index_to_offset(confidence_index)
                    current_chapter = search_center_offset+chapter_search_index
                    if offset < 0:
                        offset_results = ForcedAlignment.get_time_stamps(chapters[current_chapter-offset][0],None,transcripts_by_chapter[current_chapter])
                    else:
                        offset_results = ForcedAlignment.get_time_stamps(chapters[current_chapter][0],None,transcripts_by_chapter[current_chapter+offset])
            
                    confidence = sum([result[3] for result in offset_results])/len(offset_results)
                    confidence_search_values[chapter_search_index,confidence_index] = confidence 
                except Exception as e:
                    print("Cannot align chapter. Assume 0 confidence")
                    print(e)
        
        confidence_search_values = torch.mean(confidence_search_values,dim=0)
        offset = confidence_index_to_offset(torch.argmax(confidence_search_values))
        print("offset found:",int(offset))
        print("average confidence per offset",confidence_search_values)
        print("Aligning audiobook and ebook using found chapter offset")
        results = []
        max_overlapping_context_size =  max(len(chapters),len(transcripts_by_chapter))
        for index in range(max_overlapping_context_size):
            print(f"Aligning chapter {index+1}")
            try:
                if offset < 0:
                    audio_chapter_path = chapters[index-offset][0]
                    transcript = transcripts_by_chapter[index]
                    results.append((ForcedAlignment.get_time_stamps(audio_chapter_path,None,transcript),chapters[index-offset][1]))
                else:
                    audio_chapter_path = chapters[index][0]
                    transcript = transcripts_by_chapter[index + offset]
                    results.append((ForcedAlignment.get_time_stamps(audio_chapter_path,None,transcript),chapters[index][1]))
            except IndexError:
                break


        for chapter in chapters:
            ForcedAlignment.remove_preprocessed_audio_file_path(chapter[0])

        processed_results = []
        for chapter_index in range(len(results)):    
            time_offset = results[chapter_index][1]
            for tuple in results[chapter_index][0]:
                word = tuple[0]
                seconds_start = tuple[1] + time_offset
                seconds_end   = tuple[2] + time_offset
                score = tuple[3]
                processed_results.append((word,seconds_start,seconds_end,score))
            time_offset += seconds_start
        
        average_confidence = ForcedAlignment.gen_VTT_file(audio_file_path,transcript_file_path,out_vtt_file_path,out_confidence_append_file_path,processed_results)
        
        return average_confidence

    '''
    get_time_stamps - takes in an file path for audio and a file path for text storing the transcript 
        of the audio and returns a list of 4-tuples.
    Args:
        audio_file_path - string containing the filepath to the audiofile
        transcript_file_path - string containing the filepath to the transcript
    Returns:
        List of 4-tuples containing (word, word start in seconds, word end in seconds,confidence in word alignment)
    ''' 
    def get_time_stamps(audio_file_path : str, transcript_file_path : str, transcript = None) ->List[tuple]:
        
        if transcript is None:
            transcript_suffix = transcript_file_path.split(".")[-1]
            #fetch transcript
            #epub context may be too large for aligner to handle
            if transcript_suffix == "epub":
                transcript = epub2txt(transcript_file_path)
            else:
                with open(transcript_file_path, "r") as transcript_file:
                    transcript = transcript_file.read()
        
        preprocessed_transcript : List[str] = ForcedAlignment.preprocess_transcript(transcript)

        emissions, waveform_size = ForcedAlignment.get_emmissions_from_audio(audio_file_path)
        trimmed_emissions,preprocessed_transcript,offset = ForcedAlignment.remove_audio_header(emissions,preprocessed_transcript)

        print("preprocessed_transcript","".join(preprocessed_transcript)[:200] )

        predicted_token_indicies = torch.flatten(torch.argmax(trimmed_emissions,dim=-1))
        labeled_tokens = [ForcedAlignment.labels[index] for index in predicted_token_indicies if index !=0]
        characters_from_audio = "".join(labeled_tokens)
        print("characters_from_audio",characters_from_audio[:200])
        print("offset",offset)

        ratio = waveform_size/emissions.size(1)  #Used to convert emission frame counts to timestamps
        span_to_timestamp = lambda span: (ratio*span)/bundle.sample_rate
        
        audio_length_before_text_starts = 0
        if offset <0:
            audio_length_before_text_starts = span_to_timestamp(int(-offset))
        
        token_spans = ForcedAlignment.aligner(trimmed_emissions[0],ForcedAlignment.tokenizer(preprocessed_transcript)) 
        
        
        # span is a list of TokenSpans, where each token in the span recieves a confidence score from the model.
        average_token_score_per_span = lambda span : sum([token.score for token in span])/len(span)
        print("confidence:", sum([average_token_score_per_span(span) for span in token_spans])/len(token_spans))
        
        return [(word,audio_length_before_text_starts+span_to_timestamp(span[0].start),audio_length_before_text_starts+span_to_timestamp(span[-1].end),average_token_score_per_span(span) )  for word,span in zip(preprocessed_transcript,token_spans)]

    '''
    format_time - takes in seconds and returns VTT compliant hours:minutes:seconds.milliseconds formatting
    Args:
        seconds - float value in seconds
    Returns:
        string representation seconds in VTT compliant format    
    '''
    def format_time(seconds)->str:
        hours = int(seconds // 3600)
        minutes = int((seconds % 3600) // 60)
        secs = seconds % 60
        milliseconds = int(round((secs - int(secs)) * 1000))
        return f"{hours:02d}:{minutes:02d}:{int(secs):02d}.{milliseconds:03d}"

    '''
    gen_VTT_file - creates a VTT file given an audio file and a transcript
    Args:
        in_audio_file_path - the path to the audio
        in_transcript_file_path - the path to the transcript
        out_vtt_file_path (optional) - the path to write the VTT file to. Defaults to 'local directory/output.vtt'
        out_confidence_append_file_path (optional) - the path to write a confidence record to. Defaults to no behavior
    Returns:
        float representing average confidence across all words in transcript 
    '''
    def gen_VTT_file(in_audio_file_path : str, in_transcript_file_path : str, out_vtt_file_path = "output.vtt", out_confidence_append_file_path = None, results = None):
        confidence, vtt_text = ForcedAlignment.gen_VTT_txt(in_audio_file_path,in_transcript_file_path, results)

        with open(out_vtt_file_path, 'w') as f_out:
            f_out.write(vtt_text)

        if out_confidence_append_file_path is not None:
            with open(out_confidence_append_file_path, 'a') as f_out:
                f_out.write(f"audiobook: `{in_audio_file_path}`, ebook: `{in_transcript_file_path}`, average confidence `{confidence}`\n")
        
        return confidence

    '''
    gen_VTT_txt - creates a VTT file given an audio file and a transcript
    Args:
        in_audio_file_path - the path to the audio
        in_transcript_file_path - the path to the transcript
        results - results from alignment already done that need a VTT. If set, will override two parameters 
    Returns:
        float representing average confidence across all words in transcript, vtt text
    '''
    def gen_VTT_txt(in_audio_file_path : str, in_transcript_file_path : str, results = None):
        if results is None:
            results = ForcedAlignment.get_time_stamps(in_audio_file_path,in_transcript_file_path)
        vtt_text_list =[]
        vtt_text_list.append('WEBVTT\n\n')
        for result in results:
            word = result[0]
            start_time = result[1]
            end_time = result[2]
            formatted_start = ForcedAlignment.format_time(start_time)
            formatted_end = ForcedAlignment.format_time(end_time)
            vtt_text_list.append(f"{formatted_start} --> {formatted_end}\n")
            vtt_text_list.append(f"{word}\n\n")
        
        average_confidence = sum([result[3] for result in results])/len(results)
        vtt_text = "".join(vtt_text_list)
        return average_confidence, vtt_text