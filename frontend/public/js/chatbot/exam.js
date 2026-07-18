'use strict';

import { escapeHtml } from './state.js';
import { sanitizeHtml } from './sanitize.js';

export function parseExamPapers(content) {
  if (!content.includes('EXAMINATION PAPER') && !content.includes('Question 1')) {
    return null;
  }

  const papers = [];
  const paperSections = content.split(/---\s*EXAMINATION PAPER|EXAMINATION PAPER/i);

  paperSections.forEach((section, index) => {
    if (index === 0 && !section.trim()) return;

    const lines = section.split('\n').filter((line) => line.trim());
    if (!lines.length) return;

    const paper = {
      number: index || 1,
      totalMarks: 50,
      time: 60,
      questions: [],
    };

    const numberMatch = lines[0].match(/(\d+)/);
    if (numberMatch) paper.number = parseInt(numberMatch[1], 10);

    const marksMatch = section.match(/Total Marks[:\s]+(\d+)/i);
    if (marksMatch) paper.totalMarks = parseInt(marksMatch[1], 10);

    const timeMatch = section.match(/Time[:\s]+(\d+)/i);
    if (timeMatch) paper.time = parseInt(timeMatch[1], 10);

    const patternDifficultyFirst = /Question\s+(\d+)\s*\((\w+)\s*[-–]\s*(\d+)\s*marks?\)/gi;
    const patternMarksFirst = /Question\s+(\d+)\s*\((\d+)\s*marks?\s*[-–]\s*(\w+)\)/gi;
    const patternMarksOnly = /Question\s+(\d+)\s*\((\d+)\s*marks?\s*\)/gi;
    const questionStarts = [];
    let match;

    while ((match = patternDifficultyFirst.exec(section)) !== null) {
      questionStarts.push({
        index: match.index,
        number: parseInt(match[1], 10),
        difficulty: match[2].toLowerCase(),
        marks: parseInt(match[3], 10),
        fullMatch: match[0],
      });
    }
    while ((match = patternMarksFirst.exec(section)) !== null) {
      questionStarts.push({
        index: match.index,
        number: parseInt(match[1], 10),
        difficulty: match[3].toLowerCase(),
        marks: parseInt(match[2], 10),
        fullMatch: match[0],
      });
    }
    while ((match = patternMarksOnly.exec(section)) !== null) {
      questionStarts.push({
        index: match.index,
        number: parseInt(match[1], 10),
        difficulty: 'unspecified',
        marks: parseInt(match[2], 10),
        fullMatch: match[0],
      });
    }

    questionStarts.sort((a, b) => a.index - b.index);
    questionStarts.forEach((q, i) => {
      const nextIndex = i < questionStarts.length - 1 ? questionStarts[i + 1].index : section.length;
      const questionText = section
        .substring(q.index + q.fullMatch.length, nextIndex)
        .trim()
        .replace(/^[-–—]\s*/, '')
        .replace(/---$/, '')
        .trim();
      if (questionText) {
        paper.questions.push({
          number: q.number,
          difficulty: q.difficulty,
          marks: q.marks,
          text: questionText,
        });
      }
    });

    if (paper.questions.length > 0) papers.push(paper);
  });

  return papers.length ? papers : null;
}

export function formatExamPapers(papers) {
  let html = '<div class="exam-paper-container">';

  papers.forEach((paper, index) => {
    html += `
      <div class="exam-paper">
        <div class="exam-paper-header">
          <h3 class="exam-paper-title">
            <i class="fas fa-file-alt"></i> Examination Paper ${escapeHtml(paper.number)}
          </h3>
          <div class="exam-paper-meta">
            <div class="exam-meta-item">
              <i class="fas fa-star"></i>
              <span>Total Marks: <strong>${escapeHtml(paper.totalMarks)}</strong></span>
            </div>
            <div class="exam-meta-item">
              <i class="fas fa-clock"></i>
              <span>Time: <strong>${escapeHtml(paper.time)} minutes</strong></span>
            </div>
            <div class="exam-meta-item">
              <i class="fas fa-list-ol"></i>
              <span>Questions: <strong>${escapeHtml(paper.questions.length)}</strong></span>
            </div>
          </div>
        </div>
        <div class="exam-questions">
    `;

    paper.questions.forEach((question) => {
      const difficultyClass = String(question.difficulty || 'unspecified').toLowerCase();
      const difficultyIcon =
        difficultyClass === 'easy'
          ? 'fa-circle'
          : difficultyClass === 'medium'
            ? 'fa-adjust'
            : difficultyClass === 'hard'
              ? 'fa-circle-notch'
              : 'fa-question';

      html += `
        <div class="exam-question difficulty-${escapeHtml(difficultyClass)}">
          <div class="exam-question-header">
            <div class="exam-question-number">
              <i class="fas fa-question-circle"></i> Question ${escapeHtml(question.number)}
            </div>
            <div class="exam-question-tags">
              <span class="exam-difficulty-badge ${escapeHtml(difficultyClass)}">
                <i class="fas ${difficultyIcon}"></i> ${escapeHtml(question.difficulty)}
              </span>
              <span class="exam-marks-badge">
                <i class="fas fa-award"></i> ${escapeHtml(question.marks)} marks
              </span>
            </div>
          </div>
          <div class="exam-question-text">${escapeHtml(question.text).replace(/\n/g, '<br>')}</div>
        </div>
      `;
    });

    html += '</div></div>';

    if (index < papers.length - 1) {
      html += `
        <div class="exam-separator">
          <span class="exam-separator-text">
            <i class="fas fa-chevron-down"></i> Next Paper <i class="fas fa-chevron-down"></i>
          </span>
        </div>
      `;
    }
  });

  const totalQuestions = papers.reduce((sum, p) => sum + p.questions.length, 0);
  const avgMarks = papers.length ? Math.round(papers[0].totalMarks) : 0;

  html += `
    <div class="exam-summary">
      <h4><i class="fas fa-check-circle"></i> Exam Papers Generated Successfully!</h4>
      <p><i class="fas fa-file-pdf"></i> Total Papers: <strong>${escapeHtml(papers.length)}</strong></p>
      <p><i class="fas fa-question"></i> Total Questions: <strong>${escapeHtml(totalQuestions)}</strong></p>
      <p><i class="fas fa-trophy"></i> Marks per Paper: <strong>${escapeHtml(avgMarks)}</strong></p>
    </div>
  </div>`;

  return sanitizeHtml(html);
}
