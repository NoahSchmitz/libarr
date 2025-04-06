import threading
import time
import random
from forced_alignment import ForcedAlignment
import queue
from Levenshtein import distance as edit_distance
import os
from epub2txt import epub2txt
from tqdm import tqdm
from wispar import settings

job_queue = queue.Queue()
use_align = settings.USE_ALIGN

#TODO: Add case to split up text where eccesively large chapter in chunks or suspected discontinuities between text and audio.
#TODO: Add server cleanup upon sudden shutdown and restart
#TODO: Fix redundant checking of books once already merged (two mediums uploaded at once will try to merge with itself twice)
'''start_worker - starts a worker thread and two watchdog threads'''
def start_worker():
    #clear the queues if there's been a soft reboot (e.g. django restarting server due to changed code)
    while not job_queue.empty():
        job_queue.get_nowait()
        job_queue.task_done()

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
            job, *args = job_queue.get()
            result = job(*args)
            if result != None:
                print(f"Worker {job}({args}) returned {result}. Results will not be handled")
        except Exception as e:
            print("Worker Thread Exception:", e)
        finally:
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
def add_job_to_queue(function, args):
    job_queue.put((function,*args))

'''
cache_audiobook - caches emissions an audiobook for forced alignment processes
    Args:
        book_path - Path to the audiobook to be processes
'''
def cache_audiobook(book_path):
    ForcedAlignment.get_emissions_from_audio(book_path)

"""
attempt_merge - takes in a newly uploaded book and tries to match it with other books in library for forced alignment
Args:
    saved_book : book object that was just uploaded
"""
def attempt_merge(saved_book, models_books_objects, default_storage, django_max):
    difference_tolerance = 15
    book_values_from_db = models_books_objects.exclude(bookId=1).values_list('bookId', 'title', 'author', 'medium', 'filefield')
    mediums_calculated = []

    for bookId, title, author, medium, filefield in book_values_from_db:
        diff = calculate_difference(saved_book.title,title,saved_book.author, author)
        # switch choice if a better match is found and is within tolerance
        if diff <= difference_tolerance:
            ebook_audiobook_pairing = saved_book.medium == "ebook" and medium == "audiobook"
            audiobook_ebook_pairing = saved_book.medium == "audiobook" and medium == "ebook"
            if not (ebook_audiobook_pairing or audiobook_ebook_pairing):
                print(f"skipping {saved_book.title}({saved_book.medium}) and {title}({medium}). ")
                continue
            else:# (saved_book.medium == "ebook" and medium == "audiobook") or (saved_book.medium == "audiobook" and medium == "ebook")
                if ebook_audiobook_pairing:
                    print(f"attempting matches for {saved_book.title} and {title}")
                    ebook_path = default_storage.path(saved_book.filefield.name)
                    audiobook_path = default_storage.path(filefield)
                elif audiobook_ebook_pairing:
                    print(f"attempting matches for {saved_book.title} and {title}")
                    ebook_path = default_storage.path(filefield)
                    audiobook_path = default_storage.path(saved_book.filefield.name)

                if not settings.USE_ALIGN:
                    link_books(saved_book, bookId, models_books_objects)
                    return  
                
                spine_items = ForcedAlignment.load_spine_html(ebook_path)
                all_cfi_word_pairs = []
                print("generating cfis")
                for idx, item_id, html_str in spine_items:
                    pairs = ForcedAlignment.build_word_cfis_for_spine_item(
                        spine_index=idx,
                        item_id=item_id,
                        html_str=html_str,
                        ignore_classes_or_ids=["pg-footer", "pg-header", "pg-header-heading", "pg-title-no-subtitle", "pg-machine-header"]
                    )
                    all_cfi_word_pairs.extend(pairs)

                confidence_score, vtt_text, json_text = ForcedAlignment.gen_VTT_by_CFIs(audiobook_path,all_cfi_word_pairs)
                mediums_calculated.append((bookId, title, author, medium, filefield, confidence_score, vtt_text, json_text))

    confidence_match_threshold = ForcedAlignment.confidence_match_threshold
    medium_calculated_index = 0
    match_found = False
    best_guess = (None,float("-inf"))
    for medium in mediums_calculated:
        confidence_score = medium[5]
        if confidence_match_threshold < confidence_score:
            match_found = True
            if best_guess[1] < confidence_score:
                best_guess = (medium_calculated_index,confidence_score)
        else:
            medium_calculated_index += 1
    if saved_book.linked_medium:
        unlink_book(saved_book.bookId, models_books_objects, django_max)

    if match_found:
        new_book_id = mediums_calculated[best_guess[0]][0]
        vtt = mediums_calculated[best_guess[0]][6]
        json = mediums_calculated[best_guess[0]][7]

        new_medium_file_path = default_storage.path(mediums_calculated[best_guess[0]][4])
        # This assumes there is NOT duplicate text or audio versions, we will need more robust parsing if/when we allow that
        if saved_book.medium == "audiobook":
            file_root, file_ext = os.path.splitext(default_storage.path(saved_book.filefield.name))
        elif saved_book.medium == "ebook":
            file_root, file_ext = os.path.splitext(new_medium_file_path)
 
        vtt_save_file_path = str(file_root) + ".vtt"
        json_save_file_path = str(file_root) + ".json"
        ForcedAlignment.write_string_to_file(vtt,vtt_save_file_path)
        ForcedAlignment.write_string_to_file(json,json_save_file_path)
        
        link_books(saved_book, new_book_id, models_books_objects)
    else:
        if saved_book.linked_medium:

            unlink_book(saved_book.bookId, models_books_objects, django_max)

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

"""
link_books - Takes in a save_book and links it to an existing book_id
Args:
    saved_book: book to be linked to new_book_id
    new_book_id: book_id of existing medium to link the saved_book to
    """
def link_books(saved_book, new_book_id, models_books_objects):
        saved_book.bookId = new_book_id
        saved_book.linked_medium=True
        saved_book.save()
        mediums_updated = models_books_objects.filter(bookId=new_book_id).update(linked_medium=True)
        if mediums_updated != 2:
            print(f"Unexpected case when linking books. Encountered {mediums_updated} instead of 2. New book_id is {new_book_id}")

"""
unlink_book - Takes in a book_id and unlinks all mediums associated with given book_id
Args:
    book_id: book_id of mediums to be unlinked
"""
def unlink_book(book_id, models_books_objects, django_max):
    #Mark all books with book_id unlinked
    num_of_fields_updated = models_books_objects.filter(bookId=book_id).update(linked_medium=False)
    if num_of_fields_updated != 2:
        print(f"Unexpected case when unlinking books. Encountered {num_of_fields_updated} instead of 2. Old book_id is {book_id}")
    
    #Renumber the newly unlinked mediums, leaving only one element with the original book_id 
    keep_id = True
    book_values_from_db = models_books_objects.filter(bookId=book_id).values_list('id', 'medium', 'filefield')
    for element_id , medium, filefield in book_values_from_db:
        if medium == "audiobook":
            file_root, file_ext = os.path.splitext(filefield)
            vtt_save_file = str(file_root) + ".vtt"
            json_save_file = str(file_root) + ".json"
            try:
                os.remove(vtt_save_file)
            except FileNotFoundError:
                #no vtt to remove. Can happen when when books with identical name and author fail to align 
                pass
            try:
                os.remove(json_save_file)
            except FileNotFoundError:
                #no json to remove. Can happen when when books with identical name and author fail to align 
                pass
        if keep_id:
            keep_id = False
            continue
        else:
            highest_bookid = models_books_objects.aggregate(django_max('bookId'))['bookId__max']
            models_books_objects.filter(id=element_id).update(bookId=highest_bookid)