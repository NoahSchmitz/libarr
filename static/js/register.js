/**
 * register.js
 * This script handles the user facing password validation
 * and form submission for the registration page.
 * It checks for password requirements such as length,
 * presence of lowercase letters, uppercase letters, numbers,
 * and ensures that the password and confirmation match.
 */

// TODO: add check to ensure username is filled out and valid

document.addEventListener("DOMContentLoaded", function () {
  const myInput = document.getElementById("register_password");
  const myConfirmInput = document.getElementById("register_confirm_password")
  const letter = document.getElementById("letter");
  const capital = document.getElementById("capital");
  const number = document.getElementById("number");
  const lengthReq = document.getElementById("length_req");
  const submitButton = document.getElementById("registerUserButton");
  const passwordsMustMatch = document.getElementById("passwords_must_match")

  function passwordIsValidAndMatchesConfirmed(passwordInput, confirmPasswordInput, lengthReq, letterReq, capitalReq, numberReq) {
    return (lengthReq.classList.contains("password_valid") &&
      numberReq.classList.contains("password_valid") &&
      capitalReq.classList.contains("password_valid") &&
      letterReq.classList.contains("password_valid") &&
      passwordInput.value == confirmPasswordInput.value);
  }

  // When the user starts to type something inside the password field
  myInput.onkeyup = function () {
    // Validate lowercase letters
    var lowerCaseLetters = /[a-z]/g;
    if (myInput.value.match(lowerCaseLetters)) {
      letter.classList.remove("password_invalid");
      letter.classList.add("password_valid");
    } else {
      letter.classList.remove("password_valid");
      letter.classList.add("password_invalid");
    }

    // Validate capital letters
    var upperCaseLetters = /[A-Z]/g;
    if (myInput.value.match(upperCaseLetters)) {
      capital.classList.remove("password_invalid");
      capital.classList.add("password_valid");
    } else {
      capital.classList.remove("password_valid");
      capital.classList.add("password_invalid");
    }

    // Validate numbers
    var numbers = /[0-9]/g;
    if (myInput.value.match(numbers)) {
      number.classList.remove("password_invalid");
      number.classList.add("password_valid");
    } else {
      number.classList.remove("password_valid");
      number.classList.add("password_invalid");
    }

    // Validate length
    if (myInput.value.length >= 8) {
      lengthReq.classList.remove("password_invalid");
      lengthReq.classList.add("password_valid");
    } else {
      lengthReq.classList.remove("password_valid");
      lengthReq.classList.add("password_invalid");
    }
    // Check if all requirements are met
    console.log("Password Meets reqs? ", !passwordIsValidAndMatchesConfirmed(myInput, myConfirmInput, lengthReq, letter, capital, number));
    submitButton.disabled = !passwordIsValidAndMatchesConfirmed(myInput, myConfirmInput, lengthReq, letter, capital, number)
  }

  myConfirmInput.onkeyup = function () {
    checkForConfirmedPassword();
  }

  myConfirmInput.onpaste = function () {
    checkForConfirmedPassword();
  }

  function checkForConfirmedPassword() {
    if (myInput.value !== myConfirmInput.value) {
      passwordsMustMatch.classList.remove("password_valid");
      passwordsMustMatch.classList.add("password_invalid");
    }
    else {
      passwordsMustMatch.classList.remove("password_invalid");
      passwordsMustMatch.classList.add("password_valid");
    
    }
    submitButton.disabled = !passwordIsValidAndMatchesConfirmed(myInput, myConfirmInput, lengthReq, letter, capital, number)
  }

});