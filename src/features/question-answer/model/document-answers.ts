/** A question the document still asks. */
export interface AskedQuestion {
  /** 1-based. */
  line: number;
  statement: string;
}

/** Text of the document that carries a dated answer's stamp. */
export interface AnswerPassage {
  /** 1-based. */
  line: number;
  text: string;
  /** `answerStamp`'s words as the document holds them. */
  stamp: string;
  /** The statement of the question it stands beneath; `null` in the body. */
  under: string | null;
}

/** What one document asks and which dated answers it holds. */
export interface DocumentAnswers {
  questions: AskedQuestion[];
  passages: AnswerPassage[];
}
