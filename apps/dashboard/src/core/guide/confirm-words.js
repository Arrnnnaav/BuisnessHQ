// A confirmation must be the whole reply. "Okay, how do I..." is a new question, not a yes.
export const YES = /^\s*(yes|yeah|yep|sure|confirm|do it|go ahead|ok(ay)?|please do)(,? (please|do it|go ahead|thanks))?[\s.!]*$/i;
export const NO = /^\s*(no|nope|cancel|stop|never ?mind|don'?t)(,? (thanks|thank you|do it))?[\s.!]*$/i;
