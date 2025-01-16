import torch
import torchaudio
import os
from typing import List
from ffmpeg import FFmpeg
from pathlib import Path
import uroman
from tqdm import tqdm
from epub2txt import epub2txt

# https://pytorch.org/audio/stable/generated/torchaudio.pipelines.MMS_FA.html
from torchaudio.pipelines import MMS_FA as bundle # Get pretrained multi-language model


#TODO: Make it strip gutenberg and librivox boiler plate out ?
#TODO: Refactor code to reduce redundancy and improve readablity
'''
ForceAlignment - stores functions used to align text to audio
'''
class ForcedAlignment:
    # Reference Material November 11, 2024 - https://pytorch.org/audio/main/tutorials/forced_alignment_tutorial.html
    #                                      - https://pytorch.org/audio/stable/tutorials/forced_alignment_for_multilingual_data_tutorial.html


    device = torch.device("cuda" if torch.cuda.is_available() else "cpu" ) #use GPU if available
    model = bundle.get_model(with_star=False).to(device)             # Use Pretrained model. Don't return features
    tokenizer = bundle.get_tokenizer()
    aligner   = bundle.get_aligner()

    def get_emissions(audio_file_path):
        emissions_save_file = audio_file_path+".emissions"
        if os.path.exists(emissions_save_file):
            return torch.load(emissions_save_file,weights_only=False)
        
        audio_path_as_list = audio_file_path.split(".")
        audio_name = audio_path_as_list[-2].split("/")[-1]
        preprocessed_folder_path = str(Path(__file__).resolve().parent) + "/preprocessing"
        if not os.path.exists(preprocessed_folder_path):
            os.mkdir(preprocessed_folder_path)
        
        preprocessed_audio_file_path = preprocessed_folder_path + "/" + audio_name + "_preprocessed.wav"

        #generates model compatible audio from provided audio
        #print("processing audio")

        FFmpeg().option("y").input(audio_file_path).output(preprocessed_audio_file_path, ar = bundle.sample_rate).execute()
        waveform, sample_rate = torchaudio.load(preprocessed_audio_file_path)  # has ffmpeg and Sox system calls built-in
        
        with torch.inference_mode():                        # Use model with promise of not training it (for performance reasons)
            assert sample_rate == bundle.sample_rate
            emissions = []
            first_pass = True
            for waveform_index in tqdm(range(0,waveform.size(1),int(ForcedAlignment.context_size))):
                start_of_waveform = int(waveform_index - ( ForcedAlignment.context_overlap if not first_pass else 0))
                end_of_waveform = int(waveform_index + ForcedAlignment.context_size + ForcedAlignment.context_overlap)
                waveform_to_process = waveform[:, start_of_waveform : end_of_waveform]
                emissions_to_process , _ = ForcedAlignment.model(waveform_to_process)
                waveform_to_emmisison_coefficent = emissions_to_process.size(1)/waveform_to_process.size(1)
                #print("emissions_to_process.shape",emissions_to_process.shape)
                emission_start = int(waveform_to_emmisison_coefficent*ForcedAlignment.context_overlap)
                emission_end = emission_start + int(waveform_to_emmisison_coefficent*ForcedAlignment.context_size)
                trimmed_emissions = emissions_to_process[:,emission_start:emission_end]
                #print("trimmed_emissions.shape",trimmed_emissions.shape)
                emissions.append(trimmed_emissions)
                if first_pass:
                    first_pass = False
            
            emissions  = torch.cat(emissions,dim=1)
            #clean up preprocessing audio files and directories
            if os.path.exists(preprocessed_audio_file_path):
                os.remove(preprocessed_audio_file_path) 
            if len(os.listdir(preprocessed_folder_path)) ==0:
                os.rmdir(preprocessed_folder_path)
            
            torch.save(emissions,emissions_save_file)
            return emissions
        

    '''preprocess_transcript- takes in arbitrary string and returns the 
    list of strings that the forced alignemnt model can recognize (latin alphabet)
    Args:
        transcript - string to be processed
    Returns:
        List of Pre-processed words present in transcript
    '''
    def preprocess_transcript(transcript: str) -> List[str]:
        #set to lowercase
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

        accepted_chars =  {'a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q','r','s','t','u','v','w','x','y','z',"'"}
        preprocessed_transcript = []
        for char in transcript:
            if char in accepted_chars:
                preprocessed_transcript+=[char]
            else:
                preprocessed_transcript+=[" "]
        
        return "".join(preprocessed_transcript).strip().split()

    
    #acquired by measuring a waveform size of known media
    #MAGIC_RATIO = 28055510/1753 
    
    #converts from seconds to waveform index
    waveform_index_to_seconds = lambda index : index/(28055510/1753)
    seconds_to_waveform_index = lambda index : index*(28055510/1753)
    
    context_size = seconds_to_waveform_index(30)
    context_overlap = seconds_to_waveform_index(5)    
    assert(context_overlap<context_size)

    def split_audiobook_to_chapters(audio_file_path:str) -> List[tuple]:
        audio_path_as_list = audio_file_path.split(".")
        audio_name = audio_path_as_list[-2].split("/")[-1]
        preprocessed_folder_path = str(Path(__file__).resolve().parent) + "/preprocessing"
        if not os.path.exists(preprocessed_folder_path):
            os.mkdir(preprocessed_folder_path)
        
        preprocessed_audio_file_path_prefix = preprocessed_folder_path + "/" + audio_name + "_preprocessed_"
        
        ffmetadata_file = preprocessed_audio_file_path_prefix + "ffmetadata.txt"

        #get metadata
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
        
        if os.path.exists(ffmetadata_file):
            os.remove(ffmetadata_file)

        chapters = sorted(chapters,key= lambda x:x[0])
        output = []
        chapter_counter = 0
        for chapter in chapters:
            output_path = f"{preprocessed_audio_file_path_prefix}chapter{chapter_counter}.wav"
            chapter_counter+=1
            start_time = chapter[0]
            end_time = chapter[1]
            FFmpeg().option("y").input(audio_file_path,ss=ForcedAlignment.format_time(start_time),to=ForcedAlignment.format_time(end_time)).output(output_path, map_metadata = -1, reset_timestamps=1, ar = bundle.sample_rate) .execute()
            output.append((output_path,start_time))
        
        return output

    #TODO: make it so then it doesn't process audio more than once.
    def gen_VTT_by_chapter(audio_file_path : str, transcript_file_path : str, out_vtt_file_path = "output.vtt", out_confidence_append_file_path = None):
        transcripts_by_chapter :List[str] = epub2txt(filepath= transcript_file_path,clean=True,outputlist=True)
        chapters = ForcedAlignment.split_audiobook_to_chapters(audio_file_path)
        chapter_offset = None
        print("Checking ebook ahead offset")
        results01 = ForcedAlignment.get_time_stamps(chapters[0][0],None,transcripts_by_chapter[1])
        average_confidence01 = sum([result[3] for result in results01])/len(results01)    
        if average_confidence01>0.9:
            chapter_offset = -1
        else:
            print("Checking no ebook audiobook offset")
            results00 = ForcedAlignment.get_time_stamps(chapters[0][0],None,transcripts_by_chapter[0])
            average_confidence00 = sum([result[3] for result in results00])/len(results00)
            if average_confidence00>0.9:
                chapter_offset =0
            else:
                print("Checking audiobook ahead offset")
                results10 = ForcedAlignment.get_time_stamps(chapters[1][0],None,transcripts_by_chapter[0])
                average_confidence10 = sum([result[3] for result in results10])/len(results10)
                if  average_confidence10>0.9:
                    chapter_offset = 1
        
        results = []
        if chapter_offset is not None:
            pass
            #if chapter_offset ==0:
            #    #results.append((results00,chapters[0][1]))
            #elif chapter_offset == 1:
            #    #results.append((results10,chapters[0][1]))
            #elif chapter_offset == -1:
            #    #results.append((results01,chapters[1][1]))
        else:
            if average_confidence00>average_confidence01 and average_confidence00 > average_confidence10:
                chapter_offset = 0
                #results.append((results00,chapters[0][1]))
            elif average_confidence01>average_confidence00 and average_confidence01 > average_confidence10:
                chapter_offset = 1
                #results.append((results10,chapters[0][1]))
            elif average_confidence10>average_confidence01 and average_confidence10 > average_confidence00:
                chapter_offset = -1
                #results.append((results01,chapters[1][1]))
        
        print(f"chapter offset {chapter_offset}")
        print(f"len(chapters) {len(chapters)}")
        for index in range(0,max(len(chapters),len(transcripts_by_chapter))):
            try:
                if index+chapter_offset<0:
                    continue
                print(f"Chapter {index}")
                print("chapters[index+chapter_offset][0]",chapters[index+chapter_offset][0])
                results.append((ForcedAlignment.get_time_stamps(audio_file_path=chapters[index+chapter_offset][0], transcript_file_path=None, transcript = transcripts_by_chapter[index]),chapters[index+chapter_offset][1])) 
            except:
                continue



        for chapter in chapters:
            if os.path.exists(chapter[0]):
                os.remove(chapter[0])         

        processed_results = []
        for chapter_index in range(len(results)):    
            time_offset = results[chapter_index][1]
            #print("time_offset",time_offset)
            for tuple in results[chapter_index][0]:
                #print("tuple",tuple)
                word = tuple[0]
                #print("word",word)
                seconds_start = tuple[1] + time_offset
                #print("seconds_start",seconds_start)
                seconds_end   = tuple[2] + time_offset
                #print("seconds_end",seconds_end)
                score = tuple[3]
                #print("score",score)
                processed_results.append((word,seconds_start,seconds_end,score))
            time_offset += seconds_start
        

        with open(out_vtt_file_path, 'w') as f_out:
            f_out.write('WEBVTT\n\n')
            for result in processed_results:
                word = result[0]
                start_time = result[1]
                end_time = result[2]
                formatted_start = ForcedAlignment.format_time(start_time)
                formatted_end = ForcedAlignment.format_time(end_time)
                f_out.write(f"{formatted_start} --> {formatted_end}\n")
                f_out.write(f"{word}\n\n")
        
        average_confidence = sum([result[3] for result in processed_results])/len(processed_results)
        if out_confidence_append_file_path is not None:
            with open(out_confidence_append_file_path, 'a') as f_out:
                f_out.write(f"audiobook: `{audio_file_path}`, ebook: `{transcript_file_path}`, average confidence `{average_confidence}`\n")
        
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



        emissions = ForcedAlignment.get_emissions(audio_file_path)
        token_spans = ForcedAlignment.aligner(emissions[0],ForcedAlignment.tokenizer(preprocessed_transcript)) 
        #get waveform size
        audio_path_as_list = audio_file_path.split(".")
        audio_name = audio_path_as_list[-2].split("/")[-1]
        preprocessed_folder_path = str(Path(__file__).resolve().parent) + "/preprocessing"
        if not os.path.exists(preprocessed_folder_path):
            os.mkdir(preprocessed_folder_path)
        preprocessed_audio_file_path = preprocessed_folder_path + "/" + audio_name + "_preprocessed.wav"

        #generates model compatible audio from provided audio
        #print("processing audio")

        FFmpeg().option("y").input(audio_file_path).output(preprocessed_audio_file_path, ar = bundle.sample_rate).execute()
        waveform, sample_rate = torchaudio.load(preprocessed_audio_file_path)
        
        waveform, sample_rate = torchaudio.load(preprocessed_audio_file_path)
        ratio = waveform.size(1)/emissions.size(1)  #Used to convert frame count to timestamp
        span_to_timestamp = lambda span: ratio*span/bundle.sample_rate
        #clean up preprocessing audio files and directories
        if os.path.exists(preprocessed_audio_file_path):
            os.remove(preprocessed_audio_file_path) 
        if len(os.listdir(preprocessed_folder_path)) ==0:
            os.rmdir(preprocessed_folder_path)
        
        # span is a list of TokenSpans, where each token in the span recieves a confidence score from the model.
        average_token_score_per_span = lambda span : sum([token.score for token in span])/len(span)

        return [(word,span_to_timestamp(span[0].start),span_to_timestamp(span[-1].end),average_token_score_per_span(span) )  for word,span in zip(preprocessed_transcript,token_spans)]

    '''
    format_time - takes in seconds and returns VTT compliant hours:minutes:seconds.milliseconds formatting
    Args:
        seconds - float value in seconds of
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
        if results is None:
            results = ForcedAlignment.get_time_stamps(in_audio_file_path,in_transcript_file_path)
        
        with open(out_vtt_file_path, 'w') as f_out:
            f_out.write('WEBVTT\n\n')
            for result in results:
                word = result[0]
                start_time = result[1]
                end_time = result[2]
                formatted_start = ForcedAlignment.format_time(start_time)
                formatted_end = ForcedAlignment.format_time(end_time)
                f_out.write(f"{formatted_start} --> {formatted_end}\n")
                f_out.write(f"{word}\n\n")
        
        average_confidence = sum([result[3] for result in results])/len(results)
        if out_confidence_append_file_path is not None:
            with open(out_confidence_append_file_path, 'a') as f_out:
                f_out.write(f"audio: `{in_audio_file_path}`, transcript: `{in_transcript_file_path}`, average confidence `{average_confidence}`\n")
        
        return average_confidence
