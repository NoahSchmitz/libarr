import torch
import torchaudio
import os
from typing import List
from ffmpeg import FFmpeg
from pathlib import Path
import uroman
from tqdm import tqdm
from epub2txt import epub2txt
import nltk
nltk.download("stopwords")
from nltk.corpus import stopwords
from Levenshtein import distance as edit_distance
from Levenshtein import ratio as string_similarity
from num2words import num2words
# https://pytorch.org/audio/stable/generated/torchaudio.pipelines.MMS_FA.html
from torchaudio.pipelines import MMS_FA as bundle # Get pretrained multi-language model
import numpy as np
#TODO: Use os.path.splitext(book_file)
'''
ForceAlignment - stores functions used to align text to audio
'''
class ForcedAlignment:
    confidence_match_threshold = 0.80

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
    get_emissions_from_audio - takes in an file path for audio, processes the audio with an ML model
        and turns it to a result the aligner can process and caches the results. It also returns the waveform size
    Args:
        audio_file_path - string containing the filepath to the audiofile
        use_cache - if true, reads and writes to ".emissions" file in preprocessing directory 
    Returns:
        returns tuple of emissions from the model that the aligner can use along with the audiowaveform and a waveform size
        i.e. emissions, waveform_size
    '''
    def get_emissions_from_audio(audio_file_path, use_cache = True):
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
                waveform_to_emisison_coefficent = emissions_to_process.size(1)/waveform_to_process.size(1)
                emission_start = (int(waveform_to_emisison_coefficent*context_overlap) if not first_pass else 0)
                emission_end = emission_start + int(waveform_to_emisison_coefficent*context_size)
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
    def preprocess_transcript(transcript: str, replace_numbers_with_text = True) -> str:
        uroman_text_processor = uroman.Uroman()
        transcript = uroman_text_processor.romanize_string(transcript)
        if replace_numbers_with_text:
            digits = []
            new_transcript = []
            digit_mode = False
            for char in transcript:
                if not digit_mode:
                    if char.isdigit():
                        digit_mode=True
                    else:
                        new_transcript.append(char)

                if digit_mode:
                    if char.isdigit() or char ==".":
                        digits.append(char)
                    else:
                        number_string = "".join(digits)
                        if number_string[-1]==".":
                            number_string = number_string[:-1]
                            new_transcript.append(num2words(number_string))
                            new_transcript.append(".")
                        else:
                            new_transcript.append(num2words(number_string))
                        digits.clear()
                        digit_mode = False
                        new_transcript.append(char)    
            transcript = "".join(transcript)
            
        transcript = transcript.lower()
        #replace right single quotation mark with apostrophe
        transcript = transcript.replace("’","'")
        #replace left single quotation mark with apostrophe
        transcript = transcript.replace("‘","'")
        #replace right double quotation mark with two apostrophes
        transcript = transcript.replace("”","''")
        #replace left double quotation mark with two apostrophes
        transcript = transcript.replace("“","''")

        #replace dashes with spaces since the bundle already uses dashes to represent something else
        transcript = transcript.replace("-"," ")
        
        preprocessed_transcript =[char if char in ForcedAlignment.labels else " " for char in transcript]
        return "".join(preprocessed_transcript).strip()
    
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

        indicies_of_non_spaces_from_transcript = [index for index in range(len(characters_from_transcript)) if characters_from_transcript[index] != "'"]
        spaceless_transcript = "".join( [characters_from_transcript[index] for index in indicies_of_non_spaces_from_transcript])

        # how far to the left and right as an offset between formats to compare. mediums ought to align within 1000 characters
        format_offset_search_range = 1000
        edit_distance_search_values = torch.zeros(format_offset_search_range)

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
    
    #TODO: Add case where no pairing matches
    #TODO: add checks for out of order audio
    #TODO?: add padding to audio emissions in case edit distance trimming removes last word 
    #TODO: Fix this documentation and clean up lines of code to better explain what's going on
    '''
    split_audiobook_to_chapters - splits an audiofile containing M4b into one ".wav" per chapter and
        returns a List containing a tuple of the path to the new wav files and the start time in the original file the chapter was 
        containing the start time of each chapter
    Args:
        audio_file_path - path to audio to be processed
    Returns:
        List of tuple of file path for the new .wav file location and the start time of each chapter in the original audiobook
    '''
    def match_text_chunks_to_emissions(emissions :torch.Tensor, waveform_size: int,transcripts :List[str], span_to_timestamp ) -> List[tuple]:
        number_of_text_chapters = len(transcripts)
        greedy_token_indicies = torch.flatten(torch.argmax(emissions,dim=-1))
        #assume emission None token is mapped to 0
        indicies_of_clean_tokens_indicies = torch.where(greedy_token_indicies)[0]
        cleaned_tokens_indicies = greedy_token_indicies[indicies_of_clean_tokens_indicies]
        labeled_tokens = [ForcedAlignment.labels[index] for index in cleaned_tokens_indicies]
        characters_from_audio = "".join(labeled_tokens)
        characters_from_transcripts = ["".join(transcript) for transcript in transcripts]

        spaceless_transcripts = []
        for characters_from_transcript in characters_from_transcripts:
            indicies_of_non_spaces_from_transcript = [index for index in range(len(characters_from_transcript)) if characters_from_transcript[index] != "'" and characters_from_transcript[index] != " "]
            spaceless_transcripts.append("".join( [characters_from_transcript[index] for index in indicies_of_non_spaces_from_transcript]))


        #how many characters should be in the search window context of both mediums
        context_window_size = 100
        
        audio_chapter_starts = [0 for _ in range(number_of_text_chapters)]
        audio_chapter_ends = [0 for _ in range(number_of_text_chapters)]
        
        keep_chapter = [True for _ in range(number_of_text_chapters)]
        print("finding audiobook chapter offsets")
        for text_chapter_index in tqdm(range(number_of_text_chapters)):

            spaceless_transcript = spaceless_transcripts[text_chapter_index]
            
            start_of_chapter_text = spaceless_transcript[:context_window_size]
            end_of_chapter_text = spaceless_transcript[-context_window_size:]
            
            audio_chapter_starts[text_chapter_index] = ForcedAlignment.get_audiobook_offset(start_of_chapter_text,characters_from_audio)
            audio_chapter_ends[text_chapter_index] = ForcedAlignment.get_audiobook_offset(end_of_chapter_text,characters_from_audio)+context_window_size
            audio_chapter_text = characters_from_audio[audio_chapter_starts[text_chapter_index]:audio_chapter_ends[text_chapter_index]]
            chapter_integrity = string_similarity(spaceless_transcript,audio_chapter_text)
            print("chapter_integrity",chapter_integrity)
            if chapter_integrity < ForcedAlignment.confidence_match_threshold:
                print(f"skipping alignment for text chapter {text_chapter_index+1}")
                keep_chapter[text_chapter_index]= False
                continue
            #else:
            #    print("start of ebook chapter:",start_of_chapter_text)
            #    print("start of audio chapter",characters_from_audio[audio_chapter_starts[text_chapter_index]:audio_chapter_starts[text_chapter_index]+context_window_size])
            #    print("end of ebook chapter:",end_of_chapter_text)
            #    print("end of audio chapter",characters_from_audio[audio_chapter_ends[text_chapter_index]-context_window_size:audio_chapter_ends[text_chapter_index]])
            
            
        good_chapters = []
        emissions_and_time_offsets = []
        for chapter_index in range(number_of_text_chapters):
            if not keep_chapter[chapter_index]:
                #print(f"Skipping chapter {chapter_index+1}")
                continue
            
            audio_start_offset = audio_chapter_starts[chapter_index]
            emissions_start_index = indicies_of_clean_tokens_indicies[audio_start_offset]
            audio_end_offset = audio_chapter_ends[chapter_index]
            audio_end_offset = min(audio_end_offset,len(indicies_of_clean_tokens_indicies)-1)
            emissions_end_index = indicies_of_clean_tokens_indicies[audio_end_offset]
            chapter_emission =  emissions[:,emissions_start_index:emissions_end_index]
                                
            emissions_and_time_offsets.append( (chapter_emission,span_to_timestamp(emissions_start_index)))
            good_chapters.append(transcripts[chapter_index])

        return emissions_and_time_offsets, good_chapters
    #TODO: Fix this documentation and clean up lines of code to better explain what's going on
    def get_audiobook_offset(characters_from_text,characters_from_audio):
        context_size = len(characters_from_text)
        distances = [edit_distance(characters_from_text,characters_from_audio[offset:offset+context_size]) for offset in range(len(characters_from_audio)-context_size)]
        offset = np.argmin(distances)
        return offset
    
    #TODO:Fix documentation
    '''
    gen_VTT_by_chapter - creates a VTT text given an m4b audio file and an epub
    Args:
        in_audio_file_path - the path to the audio
        in_transcript_file_path - the path to the transcript
    Returns:
        tuple of 
            (float representing average confidence across all words in transcript,
            text to be written to a vtt file)
    '''
    def gen_VTT_by_text_chunk(audio_file_path : str, text_chunks : List[str]):

        emissions, waveform_size = ForcedAlignment.get_emissions_from_audio(audio_file_path)
        #Get emissions from each channel putting forth the highest confidence from each channel. If someone speaks in the left earm and then someone speaks in the right, we want the confidence from both to be processed and on the same channel.
        emissions = torch.max(emissions, dim=0,keepdim=True)[0]
        waveform_emission_ratio = waveform_size/emissions.size(1)  #Used to convert emission frame counts to timestamps
        span_to_timestamp = lambda span: (waveform_emission_ratio*span)/bundle.sample_rate
        
        print("expected emmissions.shape",emissions.shape)
        text_chunks = ForcedAlignment.remove_transcript_header(text_chunks)
        print("preprocessing transcript")
        preprocessed_transcripts = [ForcedAlignment.preprocess_transcript(transcript) for transcript in tqdm(text_chunks)]
        print("preprocessing transcript done")
        audiobook_emissions_by_chapter, text_chunks = ForcedAlignment.match_text_chunks_to_emissions(emissions, waveform_size, preprocessed_transcripts,span_to_timestamp)

        print("Aligning audiobook and ebook")
        results = []
        #TODO: Merge the output of match_text_chunks_to_emissions to output a single list instead of two lists of the same size. This will remove the reason for this assert statement 
        assert len(audiobook_emissions_by_chapter) == len(text_chunks)
        for index in tqdm(range(len(audiobook_emissions_by_chapter))):
            try:
                emission, time_offset = audiobook_emissions_by_chapter[index]
                transcript = text_chunks[index].split()
                results.append((ForcedAlignment.align_transcript_and_emissions(transcript,emission,span_to_timestamp),time_offset))
            except Exception as e:
                print("Alignment Exception:",e)
                
        processed_results = []
        for chapter_index in range(len(results)):
            try:
                scores = [tuple[3] for tuple in results[chapter_index][0]]
                average_score = sum(scores)/len(scores)
                #print(average_score)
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
                print("vtt generation error:",e)
        try:
            average_confidence,vtt_text = ForcedAlignment.gen_VTT_txt("","",processed_results)
        except Exception as e:
            print("vtt generation error:",e)
            average_confidence = 0
            vtt_text = ""
        return average_confidence, vtt_text
    #TODO: Add documentation
    def align_transcript_and_emissions(transcript, emissions, span_to_timestamp):
        token_spans = ForcedAlignment.aligner(emissions[0],ForcedAlignment.tokenizer(transcript)) 
        #TODO?: check condition of where there are no results length of span is zero
        # span is a list of TokenSpans, where each token in the span recieves a confidence score from the model.
        average_token_score_per_span = lambda span : sum([token.score for token in span])/len(span)
        #print("confidence:", sum([average_token_score_per_span(span) for span in token_spans])/len(token_spans))
        
        return [(word,span_to_timestamp(span[0].start),span_to_timestamp(span[-1].end),average_token_score_per_span(span) )  for word,span in zip(transcript,token_spans)]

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
        
        preprocessed_transcript : List[str] = ForcedAlignment.preprocess_transcript(transcript).split()

        emissions, waveform_size = ForcedAlignment.get_emissions_from_audio(audio_file_path)
        trimmed_emissions,preprocessed_transcript,offset = ForcedAlignment.remove_audio_header(emissions,preprocessed_transcript)

        print("preprocessed_transcript","".join(preprocessed_transcript)[:200] )

        predicted_token_indicies = torch.flatten(torch.argmax(trimmed_emissions,dim=-1))
        labeled_tokens = [ForcedAlignment.labels[index] for index in predicted_token_indicies if index !=0]
        characters_from_audio = "".join(labeled_tokens)
        print("characters_from_audio",characters_from_audio[:200])
        print("offset",offset)

        waveform_emissions_ratio = waveform_size/emissions.size(1)  #Used to convert emission frame counts to timestamps
        span_to_timestamp = lambda span: (waveform_emissions_ratio*span)/bundle.sample_rate
        
        audio_length_before_text_starts = 0
        if offset <0:
            audio_length_before_text_starts = span_to_timestamp(int(-offset))
        print("trimmed_emissions.shape",trimmed_emissions.shape)
        print("preprocessed_transcript",preprocessed_transcript)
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
    write_VTT_file - creates a VTT file given an audio file and a transcript. Is a wrapper that writes text to a given file path 
    Args:
        vtt_text - text to be written to the vtt file
        out_vtt_file_path - the path to write the VTT file to
    '''
    def write_VTT_file(vtt_text: str, out_vtt_file_path):

        with open(out_vtt_file_path, 'w') as f_out:
            f_out.write(vtt_text)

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
        if len(results) != 0:
            average_confidence = sum([result[3] for result in results])/len(results)
        else:
            average_confidence = 0
        vtt_text = "".join(vtt_text_list)
        return average_confidence, vtt_text