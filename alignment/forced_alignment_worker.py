import threading
import time
import random
from forced_alignment import ForcedAlignment
import queue
from nltk import edit_distance
from pathlib import Path

job_queue = queue.Queue()
result_queue = queue.Queue()
#TODO: Add server cleanup upon sudden shutdown and restart
'''start_worker - starts a worker thread and two watchdog threads'''
def start_worker():
    #clear the queues if there's been a soft reboot (e.g. django restarting server due to changed code)
    while not job_queue.empty():
        job_queue.get_nowait()
        job_queue.task_done()
    while not result_queue.empty():
        result_queue.get_nowait()
        result_queue.task_done()

    threads = set()
    thread_set_lock = threading.Lock()
    alignment_worker_thread = threading.Thread(target=worker, name="worker",daemon=True)
    threads.add(alignment_worker_thread)
    watchdog_thread1 = threading.Thread(target=watchdog, args=(threads,thread_set_lock), name="watchdog",daemon=True)
    watchdog_thread2 = threading.Thread(target=watchdog, args=(threads,thread_set_lock), name="watchdog",daemon=True)
    threads.add(watchdog_thread1)
    threads.add(watchdog_thread2)
    for thread in threads:
        thread.start()

'''worker - executes all functions added to the JobQueue'''
def worker():
    print("worker started")
    while True:
        try:
            store_results, job, *args = job_queue.get()
            result = job(*args)
        except Exception as e:
            result = None
            print("Worker Thread Exception:", e)
        finally:
            if store_results:
                result_queue.put(result)
            job_queue.task_done()

'''watchdog - restarts threads that die unexpectedly
    Args:
        threads - a set containing the threads to be restarted
        thread_set_lock - a semaphore to prevent multiple watchdogs from accessing the threads set at the same time
'''
def watchdog(threads,thread_set_lock):
    print("watchdog started")
    while True:
        time.sleep(random.randint(5,15))
        thread_set_lock.acquire()
        dead_threads = []
        for thread in threads:
            if not thread.is_alive():
                print(f"{thread.getName()} has died!")
                dead_threads.append(thread)
        
        for dead_thread in dead_threads:
            threads.remove(dead_thread)
            if dead_thread.getName()=="watchdog":
                print("a watchdog starts a watchdog")
                new_watchdog_thread = threading.Thread(target=watchdog, args=(threads,thread_set_lock), name="watchdog",daemon=True)
                threads.add(new_watchdog_thread)
                new_watchdog_thread.start()
            elif dead_thread.getName()=="worker":
                print("a watchdog starts a worker")
                alignment_worker_thread = threading.Thread(target=worker, name="worker",daemon=True)
                threads.add(alignment_worker_thread)
                alignment_worker_thread.start()
        thread_set_lock.release()

'''add_job_to_queue - Adds a job to the job queue
    Args:
        store_results - If not False, will add the results of the function call to the results queue
        function - function to be added to the job queue
        args - parameters to be passed into the function  
'''
def add_job_to_queue(store_results, function, args):
    job_queue.put((store_results,function,*args))

'''
cache_audiobook - caches emissions an audiobook for forced alignment processes
    Args:
        book_path - Path to the audiobook to be processes
'''
def cache_audiobook(book_path):
    add_job_to_queue(True,ForcedAlignment.split_audiobook_to_chapters,(book_path,))
    add_job_to_queue(False,cache_audiobook_chapters,())

#'''
#print_result - prints the next result in the results queue
#'''
#def print_result():
#    print("result: ",result_queue.get_nowait())
#    result_queue.task_done()

'''
cache_audiobook_chapters - takes the list of chapters off of the results queue (assumption) and processes them to generate the cached emissions
'''
def cache_audiobook_chapters():
    chapters = result_queue.get_nowait()
    for chapter in chapters:
        add_job_to_queue(False,ForcedAlignment.get_emmissions_from_audio,(chapter[0],))
        add_job_to_queue(False,ForcedAlignment.remove_preprocessed_audio_file_path,(chapter[0],))
    
    result_queue.task_done()

# Build paths inside the project like this: BASE_DIR / 'subdir'.
vtt_directory = str(Path(__file__).resolve().parent.parent/"tests/vtt_out")+"/"

"""
attempt_merge - takes in a newly uploaded book and tries to match it with other books in library for forced alignment
Args:
    models_book_objects : the model containing books objects, used to interface with database 
    default_storage : object used to map file paths to their absolute file paths
    saved_book : book object that was just uploaded
"""
def attempt_merge(models_book_objects, default_storage, saved_book):
    difference_tolerance = 15
    book_values_from_db = models_book_objects.exclude(bookId=1).values_list('bookId', 'title', 'author','medium','filefield')
    mediums_calculated = []
    for bookId, title, author, medium, filefield in book_values_from_db:
        #TODO: if linked, skip
        diff = calculate_difference(saved_book.title,title,saved_book.author, author)
        # switch choice if a better match is found and is within tolerance
        if diff <= difference_tolerance:
            mediums_calculated.append((bookId, title, author, medium, filefield))
            if saved_book.medium == "ebook" and medium == "audiobook":
                print(f"attempting matches for {saved_book.title} and {title}")
                add_job_to_queue(True,ForcedAlignment.gen_VTT_by_chapter,(default_storage.path(filefield),default_storage.path(saved_book.filefield.name)))
            elif saved_book.medium == "audiobook" and medium == "ebook":
                print(f"attempting matches for {saved_book.title} and {title}")
                add_job_to_queue(True,ForcedAlignment.gen_VTT_by_chapter,(default_storage.path(saved_book.filefield.name),default_storage.path(filefield)))
            else:
                print(f"skipping {saved_book.title} and {title} same format")    
        else:
            print(f"skipping {saved_book.title} and {title}")
    add_job_to_queue(False,process_results_of_attempted_merge,(models_book_objects, default_storage, saved_book, mediums_calculated))
    

"""
process_results_of_attempted_merge - takes the results from attempt_merge and checks to see if a match for the uploaded book is present. If present, it then updates the database accordingly
Args:
    models_book_objects : the model containing books objects, used to interface with database 
    default_storage : object used to map file paths to their absolute file paths
    saved_book : book object that was just uploaded
    mediums_calculated : List containing the details objects that pairing confidence score were generated for in attempt_merge
"""
def process_results_of_attempted_merge(models_book_objects, default_storage, saved_book, mediums_calculated):
    confidence_match_threshold = 0.80
    medium_calculated_index = 0
    match_found = False
    best_guess = (-1,float("-inf"))
    while result_queue.qsize() > 0:
        confidence_score = result_queue.get_nowait()
        result_queue.task_done()
        if confidence_match_threshold < confidence_score:
            match_found = True
            if best_guess[1] < confidence_score:
                best_guess = (medium_calculated_index,confidence_score)
        else:
            medium_calculated_index += 1

    if match_found:
        new_book_id = mediums_calculated[best_guess[0]][0]
        saved_book.bookId = new_book_id
        #TODO:  change to epub name snatching
        vtt_save_file = vtt_directory + str(saved_book.bookId) + saved_book.title + ".vtt"
        
        new_medium_file_path = default_storage.path(mediums_calculated[best_guess[0]][4])
        # This assumes there is NOT duplicate text or audio versions, we will need more robust parsing if/when we allow that
        if saved_book.medium == "ebook":
            new_book_medium_count = models_book_objects.filter(bookId=new_book_id, medium='audiobook').count()
            if new_book_medium_count > 0:
                ForcedAlignment.gen_VTT_by_chapter(new_medium_file_path,default_storage.path(saved_book.filefield.name), vtt_save_file)
                models_book_objects.filter(bookId=new_book_id).update(linked_medium=True)
        
        elif saved_book.medium == "audiobook":
            new_book_medium_count = models_book_objects.filter(bookId=new_book_id, medium='ebook').count()
            if new_book_medium_count > 0:
                ForcedAlignment.gen_VTT_by_chapter(default_storage.path(saved_book.filefield.name), new_medium_file_path, vtt_save_file)
                models_book_objects.filter(bookId=new_book_id).update(linked_medium=True)
        
        saved_book.save()

"""
calculate_difference - Takes in a pair of titles and authors for a given media (ebook, audiobook) and returns the sum of 
the Levenshtein edit distance for a normalized string representation of the title and, if given, the author. 
Args:
    title1: title of the media
    title2: title of the media to compare (can be Unknown)
    author1: author of the media
    author2: author of the media to compare (can be Unknown)
Returns:
    int ID that is the added edit distance between parameters 
"""
def calculate_difference(title1 :str, title2: str, author1:str, author2:str)->int:
    # set to lowercase and remove any characters from string that are not in alphabet of accepted characters
    normalize = lambda strin : "".join([ (char if char.isalpha() else "")  for char in strin.lower()])
    total_diff = 0
    total_diff += edit_distance(normalize(title1),normalize(title2))
    
    if author1 and author2 and author1 != "Unknown" and author2 != "Unknown":
        total_diff += edit_distance(normalize(author1),normalize(author2))

    return total_diff
