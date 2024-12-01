import torch
import torchaudio
import os
from typing import List
from ffmpeg import FFmpeg
from pathlib import Path
import uroman


# https://pytorch.org/audio/stable/generated/torchaudio.pipelines.MMS_FA.html
from torchaudio.pipelines import MMS_FA as bundle # Get pretrained multi-language model



# ForceAlignment stores functions used to align text to audio
class ForcedAlignment:
    # Reference Material November 11, 2024 - https://pytorch.org/audio/main/tutorials/forced_alignment_tutorial.html
    #                                      - https://pytorch.org/audio/stable/tutorials/forced_alignment_for_multilingual_data_tutorial.html

    # takes in arbitrary string and returns the list of strings that the forced alignemnt model can recognize (latin alphabet)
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
    

    # takes in an file path for audio and a file path for text storing the transcript 
    # of the audio and returns a list of 3-tuples.
    # (
    #   word,
    #   word start in seconds,
    #   word end in seconds
    # ) 
    #
    def get_time_stamps(audio_file_path : str, transcript_file_path : str) ->List[tuple]:
        
        #fetch transcript
        transcript_file = open(transcript_file_path, "r")
        transcript = transcript_file.read()
        transcript_file.close()
        
        preprocessed_transcript : List[str] = ForcedAlignment.preprocess_transcript(transcript)

        # prepares directory to store preprocessed audio
        audio_path_as_list = audio_file_path.split(".")
        audio_name = audio_path_as_list[-2].split("/")[-1]
        preprocessed_audio_folder_path = str(Path(__file__).resolve().parent) + "/preprocessing"
        if not os.path.exists(preprocessed_audio_folder_path):
            os.mkdir(preprocessed_audio_folder_path)
        
        preprocessed_audio_file_path = preprocessed_audio_folder_path + "/" + audio_name + "_preprocessed.wav"
        
        #generates model compatible audio from provided audio
        FFmpeg().option("y").input(audio_file_path).output(preprocessed_audio_file_path, ar = bundle.sample_rate).execute()

        
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu" ) #use GPU if available
        model = bundle.get_model(with_star=False).to(device)             # Use Pretrained model. Don't return features
        tokenizer = bundle.get_tokenizer()
        aligner   = bundle.get_aligner()
        with torch.inference_mode():                        # Use model with promise of not training it (for performance reasons)
            waveform, sample_rate = torchaudio.load(preprocessed_audio_file_path)  # has ffmpeg and Sox system calls built-in
            assert sample_rate == bundle.sample_rate
            emissions, _ = model(waveform.to(device))       
            token_spans = aligner(emissions[0],tokenizer(preprocessed_transcript)) 
        
        ratio = waveform.size(1)/emissions.size(1)  #Used to convert frame count to timestamp
        span_to_timestamp = lambda span: ratio*span/sample_rate

        #clean up preprocessing audio files and directories
        if os.path.exists(preprocessed_audio_file_path):
            os.remove(preprocessed_audio_file_path) 
        if len(os.listdir(preprocessed_audio_folder_path)) ==0:
            os.rmdir(preprocessed_audio_folder_path)
        
        # span is a list of TokenSpans, where each token in the span recieves a confidence score from the model.
        average_token_score_per_span = lambda span : sum([token.score for token in span])/len(span)

        return [(word,span_to_timestamp(span[0].start),span_to_timestamp(span[-1].end),average_token_score_per_span(span) )  for word,span in zip(preprocessed_transcript,token_spans)]
