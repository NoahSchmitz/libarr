import torch
import torchaudio
import os
from typing import List
import uroman
from tqdm import tqdm
import nltk
nltk.data.path.append("/app/nltk_data")
from nltk.corpus import stopwords
from Levenshtein import distance as edit_distance
from Levenshtein import ratio as string_similarity
from num2words import num2words
#See for more details: https://pytorch.org/audio/stable/generated/torchaudio.pipelines.MMS_FA.html
from torchaudio.pipelines import MMS_FA as bundle # Get pretrained multi-language model
import numpy as np

'''
ForceAlignment - stores functions used to align text to audio
'''
class ForcedAlignment:
    confidence_match_threshold = 0.80

    # Reference Material November 11, 2024 - https://pytorch.org/audio/main/tutorials/forced_alignment_tutorial.html
    #                                      - https://pytorch.org/audio/stable/tutorials/forced_alignment_for_multilingual_data_tutorial.html
    #                    January  20, 2025 - https://pytorch.org/audio/stable/tutorials/speech_recognition_pipeline_tutorial.html

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu" ) # use GPU if available
    model = bundle.get_model(with_star=False).to(device)             # use pretrained model from MMS_FA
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
            preprocessing_audio_file_path_prefix, _ = os.path.splitext(audio_file_path)
            emissions_save_file = preprocessing_audio_file_path_prefix + "_emissions.cache"
            waveform_size_save_file = preprocessing_audio_file_path_prefix + "_waveformsize.cache"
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
            print("Processing audiofile")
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

    '''
    remove_transcript_header - takes in an ebook split into chapters and removes repeated text from
        the beginning of each chapter and removes chapters that are extremely small
    Args:
        collection_of_chapters - A list of strings, each containing a chapter of an ebook
    Returns:
        returns A list of strings, each continaing a cleaned chapter of the ebook
        '''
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
    
    #TODO: add a case to handle chapters that have the same start and end since these lead to false positives of chapters, which leads to the false positives failing to match and getting excluded 
    #TODO: Determine how to handle if audiobook and ebook chapters are out of order of each other.
    #TODO: add checks for out of order audio
    #TODO?: add padding to audio emissions in case edit distance trimming removes last word 
    '''
    match_text_chunks_to_emissions - Takes in the emisssions of an audiobook and a 
        list of text to try to match to the audiobook. It then returns a list of 
        audio emissios offsets and the associated chapter it matched to, discarding 
        any chapters that do not have a match to the audio.
    Args:
        emissions - emisssions generated from the audiobook
        transcripts - list of text to match to the emisssions
        span_to_timestamp - function to convert a span offset into human readable time 
    Returns:
        List of tuples containing (audio emission for the transcipt, the number of seconds into the entire audiobook the chapter starts, and their associated chapter
    '''
    def match_text_chunks_to_emissions(emissions :torch.Tensor, transcripts :List[str], span_to_timestamp ) -> List[tuple]:
        number_of_text_chapters = len(transcripts)
        # Take the emissions and find which letters are associated with the emission at each point slice of audio (indicies are mapped associated with specific letters)
        greedy_token_indicies = torch.flatten(torch.argmax(emissions,dim=-1))
        #find where letters are associated and skip over where there are no letters in the audio. More technically, assume emission None token is mapped to 0
        indicies_of_clean_tokens_indicies = torch.where(greedy_token_indicies)[0]
        #these are the indicies (to map to letters) of the slices of audio that have letters associated with them
        cleaned_tokens_indicies = greedy_token_indicies[indicies_of_clean_tokens_indicies]
        #These are the letters in the audio
        labeled_tokens = [ForcedAlignment.labels[index] for index in cleaned_tokens_indicies]
        
        #converting the letters into a string 
        characters_from_audio = "".join(labeled_tokens)

        #how many characters should be in the search window context of both mediums
        context_window_size = 100
        
        emissions_and_time_offsets_and_good_chapters = []
        print("Finding audiobook chapter offsets")
        for text_chapter_index in tqdm(range(number_of_text_chapters)):
            #turns the transcript (list of words) into a single string. No spaces are present in final string because the list of words were sepearted based on white space
            characters_from_transcript = "".join(transcripts[text_chapter_index])
            #find the characters in the transcript that are not commas since commas are not reliably outputed by the audio module. These will also be needed to map back to the transcipt after an offset between audio and text is found.
            #TODO?: Remove possibly redudant white space checking removal
            indicies_of_valid_labels_from_transcript = [index for index in range(len(characters_from_transcript)) if characters_from_transcript[index] != "'" and characters_from_transcript[index] != " "]
            #Removing the spaces from the trasncript since spaces are not present in audio slices 
            cleaned_spaceless_transcript = "".join( [characters_from_transcript[index] for index in indicies_of_valid_labels_from_transcript])
            
            start_of_chapter_text = cleaned_spaceless_transcript[:context_window_size]
            end_of_chapter_text = cleaned_spaceless_transcript[-context_window_size:]
            
            audio_chapter_starts = ForcedAlignment.get_audiobook_offset(start_of_chapter_text,characters_from_audio)
            audio_chapter_ends = ForcedAlignment.get_audiobook_offset(end_of_chapter_text,characters_from_audio)+context_window_size
            audio_chapter_text = characters_from_audio[audio_chapter_starts:audio_chapter_ends]
            chapter_integrity = string_similarity(cleaned_spaceless_transcript,audio_chapter_text)
            if chapter_integrity > ForcedAlignment.confidence_match_threshold:
                emissions_start_index = indicies_of_clean_tokens_indicies[audio_chapter_starts]
                audio_chapter_ends = min(audio_chapter_ends,len(indicies_of_clean_tokens_indicies)-1)
                emissions_end_index = indicies_of_clean_tokens_indicies[audio_chapter_ends]
                chapter_emission =  emissions[:,emissions_start_index:emissions_end_index]
                emissions_and_time_offsets_and_good_chapters.append( (chapter_emission,span_to_timestamp(emissions_start_index),transcripts[text_chapter_index]))
        
        return emissions_and_time_offsets_and_good_chapters

    '''
    get_audiobook_offset - Given a snippet of text and a large selection of noisy text, returns
      how far into the large selection of text the snippet of text starts, using
        fuzzy matching.
    Args:
        characters_from_text - snippet of text to be looked for
        characters_from_audio - a large string that is being search through
    Returns:
        Integer representing the offset of how far into the characters_from_audio the characters_from_text is found
    '''
    def get_audiobook_offset(characters_from_text,characters_from_audio) -> int:
        context_size = len(characters_from_text)
        distances = [edit_distance(characters_from_text,characters_from_audio[offset:offset+context_size]) for offset in range(len(characters_from_audio)-context_size)]
        offset = int(np.argmin(distances))
        return offset
    
    '''
    gen_VTT_by_text_chunk - creates a VTT text given an audio file and text broken up into smaller processiable chunks,
      preferably by chapter or where else there may be a disimilarity between the text
        and the audio. If chunks too big, will use too much RAM and crash. 
    Args:
        audio_file_path - the path to the audio file
        text_chunks - text that has been broken down into chunks. E.G. Each chunk is a chapter.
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
        text_chunks = ForcedAlignment.remove_transcript_header(text_chunks)
        print("Preprocessing text")
        preprocessed_transcripts = [ForcedAlignment.preprocess_transcript(transcript) for transcript in tqdm(text_chunks)]
        audiobook_emissions_by_chapter_and_text_chunks = ForcedAlignment.match_text_chunks_to_emissions(emissions, preprocessed_transcripts,span_to_timestamp)
        print("Aligning audiobook and ebook")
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
                print("vtt generation error:",e)
        try:
            average_confidence,vtt_text = ForcedAlignment.gen_VTT_txt(processed_results)
        except Exception as e:
            print("vtt generation error:",e)
            average_confidence = 0
            vtt_text = ""
        return average_confidence, vtt_text
    
    '''
    align_transcript_and_emissions - takes in text and emissions and returns a list of tuples containing the alignment of the text to the emissions.
    Args:
        transcript - text to be aligned to the audio
        emissions - emissions representation of the audio
        span_to_timestamp - function to map emissions offset to human readable time
    Returns:
        List of tuples containing (word,
                        time start,
                        time stop,
                        confidence score)
    '''
    def align_transcript_and_emissions(transcript, emissions, span_to_timestamp):
        token_spans = ForcedAlignment.aligner(emissions[0],ForcedAlignment.tokenizer(transcript)) 
        #TODO?: check condition of where there are no results length of span is zero
        # span is a list of TokenSpans, where each token in the span recieves a confidence score from the model.
        average_token_score_per_span = lambda span : sum([token.score for token in span])/len(span)

        return [(word,span_to_timestamp(span[0].start),span_to_timestamp(span[-1].end),average_token_score_per_span(span) )  for word,span in zip(transcript,token_spans)]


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
    gen_VTT_txt - creates a VTT file given alignment data
    Args:
        results - results from alignment already done that need a VTT. If set, will override two parameters 
    Returns:
        float representing average confidence across all words in transcript, vtt text
    '''
    def gen_VTT_txt(results):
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